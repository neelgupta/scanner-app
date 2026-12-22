/**
 * User activity (admin panel → User activity): what each user did and where they stopped, so support can contact
 * them. Rows come from the server (actions it sees, see ROUTE_ACTIONS in http.ts), from the app and web panel
 * (screens opened, and a few actions only the phone sees: POST /activity), and from support's notes.
 * Kept for KEEP_DAYS. The journey steps are worked out from the data itself (cards, payments, …), so users from
 * before this log have them too.
 */
import type { Db } from "./db";
import { ACTIONS, type ActivityEvent, type ActivityGroup, type ActivityUser, STEPS, type StepKey, groupOf } from "./activityNames";

const KEEP_DAYS = 365;
const DAY = 86_400_000;

export type Channel = "app" | "web" | "support";
export type NewActivity = {
  kind: "screen" | "action" | "note";
  name: string;
  screen?: string | null;
  channel?: Channel;
  appVersion?: string | null;
  detail?: Record<string, unknown> | null;
  at?: Date;
};

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

export class ActivityStore {
  private lastPrune = 0;
  constructor(private readonly db: Db) {}

  /** Records what a user did. Never fails the request it's part of: problems are only logged. */
  async log(user: { id: string; username: string }, items: NewActivity | NewActivity[]): Promise<void> {
    const list = Array.isArray(items) ? items : [items];
    if (!list.length) return;
    try {
      await this.db.query(
        `insert into user_activity (user_id, username, at, kind, name, screen, channel, app_version, detail)
         select $1, $2, x.at, x.kind, x.name, x.screen, x.channel, x.app_version, x.detail
         from jsonb_to_recordset($3::jsonb) as x(at timestamptz, kind text, name text, screen text, channel text, app_version text, detail jsonb)`,
        [
          user.id,
          user.username,
          JSON.stringify(
            list.map((a) => ({
              at: (a.at ?? new Date()).toISOString(),
              kind: a.kind,
              name: a.name,
              screen: a.screen ?? null,
              channel: a.channel ?? "app",
              app_version: a.appVersion ?? null,
              detail: a.detail ?? null,
            })),
          ),
        ],
      );
      if (Date.now() - this.lastPrune > DAY) {
        this.lastPrune = Date.now();
        await this.db.query("delete from user_activity where at < now() - $1::interval and kind <> 'note'", [`${KEEP_DAYS} days`]);
      }
    } catch (e) {
      console.warn(`Couldn't save user activity: ${(e as Error).message}`);
    }
  }

  /** Same, for a user known only by username (payments settled in the background). */
  async logFor(username: string, item: NewActivity): Promise<void> {
    const [u] = await this.db.query("select id, username from users where username = $1", [username]).catch(() => []);
    if (u) await this.log({ id: u.id, username: u.username }, item);
  }

  /**
   * One user's timeline, newest first, a page at a time: filtered by kind of activity (group), channel and dates
   * (from / to: YYYY-MM-DD, India time, to inclusive). Also how many of each group are in the other filters.
   */
  async timeline(
    username: string,
    f: { group?: ActivityGroup; channel?: Channel; from?: string; to?: string; offset?: number; limit?: number } = {},
  ): Promise<{ events: ActivityEvent[]; total: number; groups: Partial<Record<ActivityGroup, number>> }> {
    const where = ["u.username = $1"];
    const params: unknown[] = [username];
    const add = (sql: string, v: unknown) => {
      params.push(v);
      where.push(sql.replace("?", `$${params.length}`));
    };
    if (f.channel) add("a.channel = ?", f.channel);
    if (f.from) add("a.at >= (?::date)::timestamp at time zone 'Asia/Kolkata'", f.from);
    if (f.to) add("a.at < (?::date + 1)::timestamp at time zone 'Asia/Kolkata'", f.to);
    const base = where.join(" and ");
    // Counts per group: everything but the group filter (for the filter's chips).
    const counts = await this.db.query(
      `select a.kind, a.name, count(*)::int as n from user_activity a join users u on u.id = a.user_id where ${base} group by 1, 2`,
      params,
    );
    const groups: Partial<Record<ActivityGroup, number>> = {};
    for (const c of counts) {
      const g = c.kind === "note" ? "support" : groupOf(c.kind, c.name);
      groups[g] = (groups[g] ?? 0) + c.n;
    }
    if (f.group === "screen") where.push("a.kind = 'screen'");
    else if (f.group === "support") where.push("a.kind = 'note'");
    else if (f.group) {
      const names = Object.entries(ACTIONS)
        .filter(([, a]) => a.group === f.group)
        .map(([n]) => n);
      add("a.kind = 'action' and a.name = any(?)", names);
    }
    const total = f.group ? (groups[f.group] ?? 0) : Object.values(groups).reduce((a, b) => a + (b ?? 0), 0);
    const limit = Math.min(Math.max(f.limit ?? 50, 1), 200);
    const offset = Math.max(0, f.offset ?? 0);
    const rows = await this.db.query(
      `select a.id, a.at, a.kind, a.name, a.screen, a.channel, a.app_version, a.detail
       from user_activity a join users u on u.id = a.user_id
       where ${where.join(" and ")}
       order by a.at desc, a.id desc limit ${limit} offset ${offset}`,
      params,
    );
    return {
      total,
      groups,
      events: rows.map((r) => ({
        id: String(r.id),
        at: iso(r.at)!,
        kind: r.kind,
        name: r.name,
        screen: r.screen,
        channel: r.channel,
        appVersion: r.app_version,
        detail: r.detail,
      })),
    };
  }

  /**
   * Every app user (not admins) with their journey and last activity. plans: each user's plan state, from billing.
   */
  async users(
    plans: Record<string, { plan: ActivityUser["plan"]; planName: string | null }>,
    opts: { username?: string; now?: Date } = {},
  ): Promise<ActivityUser[]> {
    const now = opts.now ?? new Date();
    const rows = await this.db.query(
      `select u.id, u.username, u.name, coalesce(u.email, u.removed_email) as email, u.phone, u.created, u.removed_at, u.self_deleted_at,
         (u.google_sub is not null) as google, uu.last_seen, coalesce(uu.total_scans, 0) as scans,
         c.first_scan, c.first_saved, c.first_synced, c.contacts,
         (select min(p.paid_at) from payments p where p.status = 'paid' and (p.user_id = u.id or (p.user_id is null and p.username = u.username))) as first_paid,
         least(
           (select min(o.sent_at) from email_outbox o where o.user_id = u.id and o.status = 'sent'),
           (select min(a.at) from user_activity a where a.user_id = u.id
              and a.name in ('message_drafted', 'whatsapp_opened', 'called', 'followup_scheduled', 'email_sent'))
         ) as first_followup,
         (select a.detail->>'method' from user_activity a where a.user_id = u.id and a.name = 'signed_up' order by a.at limit 1) as signup_method,
         la.kind as last_kind, la.name as last_name, la.screen as last_screen_of, la.channel as last_channel, la.at as last_at,
         ls.name as last_screen,
         (select array_agg(distinct a.channel) from user_activity a where a.user_id = u.id and a.channel <> 'support') as channels,
         (select a.app_version from user_activity a where a.user_id = u.id and a.app_version is not null order by a.at desc limit 1) as app_version,
         (select count(*)::int from user_activity a where a.user_id = u.id and a.name = 'app_crashed') as crashes,
         ln.at as note_at, ln.detail->>'by' as note_by, ln.detail->>'note' as note, ln.detail->>'outcome' as note_outcome
       from users u
       left join usage_users uu on uu.username = u.username
       left join lateral (
         select min(created) as first_scan, min(saved_at) as first_saved,
                min(synced_at) filter (where drive = 'synced') as first_synced,
                count(*) filter (where saved_at is not null and deleted_at is null)::int as contacts
         from cards where user_id = u.id
       ) c on true
       left join lateral (
         select kind, name, screen, channel, at from user_activity where user_id = u.id and kind <> 'note' order by at desc, id desc limit 1
       ) la on true
       left join lateral (
         select name from user_activity where user_id = u.id and kind = 'screen' order by at desc, id desc limit 1
       ) ls on true
       left join lateral (
         select at, detail from user_activity where user_id = u.id and kind = 'note' order by at desc, id desc limit 1
       ) ln on true
       where not u.admin and ($1::text is null or u.username = $1)`,
      [opts.username ?? null],
    );
    return rows.map((r) => {
      const steps: Record<StepKey, string | null> = {
        signed_up: iso(r.created),
        first_scan: iso(r.first_scan) ?? (r.scans > 0 ? iso(r.created) : null),
        saved_card: iso(r.first_saved),
        google_sheet: iso(r.first_synced),
        followed_up: iso(r.first_followup),
        bought_plan: iso(r.first_paid),
      };
      let furthest: StepKey = "signed_up";
      for (const s of STEPS) if (steps[s.key]) furthest = s.key;
      const next = STEPS.find((s) => !steps[s.key])?.key ?? null;
      const times = [r.last_seen, r.last_at].filter(Boolean).map((d) => new Date(d).getTime());
      const lastActive = times.length ? new Date(Math.max(...times)) : null;
      // No account row yet: they haven't scanned, so they still have all their free scans.
      const plan = plans[r.username] ?? { plan: "free" as const, planName: null };
      return {
        username: r.username,
        name: r.name ?? null,
        email: r.email ?? null,
        phone: r.phone ?? null,
        created: iso(r.created)!,
        removed: r.self_deleted_at ? "self" : r.removed_at ? "admin" : null,
        signupMethod: r.signup_method === "google" || (!r.signup_method && r.google) ? "google" : "password",
        steps,
        furthest,
        next,
        scans: Number(r.scans) || 0,
        contacts: Number(r.contacts) || 0,
        plan: plan.plan,
        planName: plan.planName,
        lastActive: lastActive?.toISOString() ?? null,
        daysInactive: lastActive ? Math.max(0, Math.floor((startOfDay(now) - startOfDay(lastActive)) / DAY)) : null,
        last: r.last_at ? { kind: r.last_kind, name: r.last_name, screen: r.last_screen_of, channel: r.last_channel, at: iso(r.last_at)! } : null,
        lastScreen: r.last_screen ?? null,
        channels: (r.channels ?? []).filter(Boolean),
        appVersion: r.app_version ?? null,
        crashes: r.crashes ?? 0,
        lastNote: r.note_at ? { at: iso(r.note_at)!, by: r.note_by ?? "", note: r.note ?? "", outcome: r.note_outcome ?? null } : null,
      } satisfies ActivityUser;
    });
  }
}

/** Midnight (India time) of a date, in ms: "days inactive" counts calendar days. */
function startOfDay(d: Date): number {
  const ist = d.getTime() + 5.5 * 3_600_000;
  return ist - (ist % DAY);
}
