/**
 * Push notifications (Firebase Cloud Messaging, HTTP v1). The app registers its phone's token (POST /push-token);
 * the server sends with a Firebase service account (FCM_SERVICE_ACCOUNT: the key's file path, or its JSON).
 * Without it nothing is sent and nothing fails. Sending never gets in the way of the request that caused it.
 */
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { config } from "./config";
import type { Db } from "./db";

type Account = { project_id: string; client_email: string; private_key: string };

let account: Account | null | undefined;
function loadAccount(): Account | null {
  if (account !== undefined) return account;
  const raw = config.fcmServiceAccount;
  try {
    account = raw ? (JSON.parse(raw.startsWith("{") ? raw : readFileSync(raw, "utf8")) as Account) : null;
  } catch (e) {
    console.warn(`Push notifications are off: couldn't read FCM_SERVICE_ACCOUNT (${(e as Error).message}).`);
    account = null;
  }
  return account;
}

let cached: { token: string; until: number } | null = null;
async function accessToken(a: Account): Promise<string> {
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({
    iss: a.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const sig = createSign("RSA-SHA256").update(unsigned).sign(a.private_key).toString("base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Google sign-in for push failed (${res.status})`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: body.access_token, until: Date.now() + body.expires_in * 1000 };
  return cached.token;
}

export type PushMessage = { title: string; body: string; data?: Record<string, string> };

/** A phone's token Google says is no longer valid (app uninstalled, token rotated): it should be forgotten. */
type Result = "ok" | "gone" | "failed";

async function sendOne(a: Account, token: string, m: PushMessage): Promise<Result> {
  try {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${a.project_id}/messages:send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${await accessToken(a)}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: m.title, body: m.body },
          data: m.data ?? {},
          android: { priority: "HIGH", notification: { channel_id: "nearby" } },
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return "ok";
    const text = await res.text();
    console.warn(`Push not sent (Firebase answered ${res.status}): ${text.replace(/\s+/g, " ").slice(0, 300)}`);
    return res.status === 404 || text.includes("UNREGISTERED") || text.includes("INVALID_ARGUMENT") ? "gone" : "failed";
  } catch (e) {
    console.warn(`Push not sent (couldn't reach Firebase): ${(e as Error).message}`);
    return "failed";
  }
}

/**
 * Everyone nearby is told every time someone becomes active. Only two safety limits remain: how many nearby alerts one
 * person may get in an hour (a flood guard), and a short pause before they hear about the same person again (0 = none).
 * Set NEARBY_MAX_PER_HOUR and NEARBY_SAME_PERSON_MINUTES to change them.
 */
const MAX_PER_HOUR = Math.max(1, Number(process.env.NEARBY_MAX_PER_HOUR) || 60);
const SAME_PERSON_MINUTES = Math.max(0, Number(process.env.NEARBY_SAME_PERSON_MINUTES ?? 0) || 0);

export class PushStore {
  constructor(private readonly db: Db) {}

  get enabled(): boolean {
    return !!loadAccount();
  }

  async saveToken(userId: string, token: string, platform: string | null): Promise<void> {
    await this.db.query(
      `insert into push_tokens (token, user_id, platform) values ($1, $2, $3)
       on conflict (token) do update set user_id = $2, platform = $3, updated = now()`,
      [token, userId, platform],
    );
  }

  async removeToken(userId: string, token: string): Promise<void> {
    await this.db.query("delete from push_tokens where token = $1 and user_id = $2", [token, userId]);
  }

  /** Sends to every phone of these users; forgets the tokens Google rejects. Returns how many were delivered. */
  async sendTo(userIds: string[], m: PushMessage): Promise<number> {
    const a = loadAccount();
    if (!a || !userIds.length) return 0;
    const rows = await this.db.query<{ token: string }>("select token from push_tokens where user_id = any($1::uuid[])", [userIds]);
    let sent = 0;
    const gone: string[] = [];
    for (const { token } of rows) {
      const r = await sendOne(a, token, m);
      if (r === "ok") sent++;
      else if (r === "gone") gone.push(token);
    }
    if (gone.length) await this.db.query("delete from push_tokens where token = any($1::text[])", [gone]).catch(() => {});
    return sent;
  }

  /**
   * `newcomer` just became active on the map at (lat, lng): tells the others who are active, have a phone
   * registered and chose a distance that reaches them. Skips anyone who already got MAX_PER_HOUR alerts this hour (and,
   * if set, anyone told about this person a moment ago). Never throws.
   */
  async nearbyAlert(newcomer: { id: string; name: string }, lat: number, lng: number, seenHours: number): Promise<void> {
    if (!this.enabled) {
      console.warn("Nearby alert skipped: push is off (FCM_SERVICE_ACCOUNT is not set or couldn't be read).");
      return;
    }
    try {
      const rows = await this.db.query<{ id: string; km: number }>(
        `with q as (select $2::float8 as lat, $3::float8 as lng)
         select * from (
           select n.user_id as id,
                  12742 * asin(least(1, sqrt(
                    power(sin(radians(n.lat - q.lat) / 2), 2) +
                    cos(radians(q.lat)) * cos(radians(n.lat)) * power(sin(radians(n.lng - q.lng) / 2), 2)
                  ))) as km, n.km as reach
           from q, network n
           join users u on u.id = n.user_id and u.removed_at is null
           where n.user_id <> $1::uuid
             and n.updated > now() - make_interval(hours => $4::int)
             and n.lat between q.lat - n.km / 111.0 - 0.01 and q.lat + n.km / 111.0 + 0.01
             and exists (select 1 from push_tokens t where t.user_id = n.user_id)
             and not exists (select 1 from push_log l where l.recipient_id = n.user_id and l.newcomer_id = $1::uuid
                             and l.at > now() - make_interval(mins => $5::int))
             and (select count(*) from push_log l where l.recipient_id = n.user_id and l.at > now() - interval '1 hour') < $6::int
         ) t where km <= reach order by km limit 500`,
        [newcomer.id, lat, lng, seenHours, SAME_PERSON_MINUTES, MAX_PER_HOUR],
      );
      console.info(`Nearby alert for ${newcomer.name}: ${rows.length} user(s) in range with a registered phone.`);
      for (const r of rows) {
        const km = Math.max(0.1, Math.round(r.km * 10) / 10);
        const sent = await this.sendTo([r.id], {
          title: "Someone is active nearby",
          body: `${newcomer.name} just joined My network, ${km} km from you.`,
          data: { type: "network" },
        });
        if (sent) await this.db.query("insert into push_log (recipient_id, newcomer_id) values ($1, $2)", [r.id, newcomer.id]);
      }
      await this.db.query("delete from push_log where at < now() - interval '7 days'").catch(() => {});
    } catch (e) {
      console.warn(`Couldn't send nearby alerts: ${(e as Error).message}`);
    }
  }
}
