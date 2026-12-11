/**
 * Mail accounts: the mailboxes NoKard's system email goes out from (admin panel → Email → Mail accounts).
 * Plain SMTP, or a Gmail account connected with Google sign-in (OAuth). Several can be active: sends take turns
 * (the one used longest ago goes next), so no single mailbox hits its provider's limit.
 *
 * Secrets (SMTP password, Google refresh token) are encrypted (AES-256-GCM, key from SESSION_SECRET; lib/secrets.ts)
 * and only read here when sending or testing; lists and the API never include them.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "./config";
import { type Db, iso } from "./db";
import { type SenderAccount, mailProvider } from "./mailProvider";
import { decrypt, encrypt } from "./secrets";

export const GOOGLE_MAIL_SCOPES = ["https://mail.google.com/", "https://www.googleapis.com/auth/userinfo.email"];

export type MailAccount = {
  id: string;
  authType: "smtp" | "oauth_google";
  label: string;
  fromName: string | null;
  fromEmail: string;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpUser: string | null;
  /** A password is stored (it's never sent to the browser). */
  hasPassword: boolean;
  active: boolean;
  lastUsedAt: string | null;
  createdBy: string | null;
  created: string;
  updated: string;
};

export type SmtpIn = {
  label: string;
  fromName: string | null;
  fromEmail: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string | null;
  /** Blank on edit: keep the stored one. */
  smtpPass: string | null;
};

/** The stored secrets can't be decrypted: SESSION_SECRET changed since they were saved. */
export class MailboxUnreadable extends Error {
  constructor(label: string) {
    super(`Reconnect this mailbox ("${label}"): its saved password or Google sign-in can't be read any more (the server's secret changed).`);
  }
}

export class NoMailAccount extends Error {
  constructor() {
    super("No mailbox to send from. Activate a mail account in the admin panel (Email → Mail accounts), or set SMTP_HOST in web/.env.");
  }
}

const COLS = `id, auth_type, label, from_name, from_email, smtp_host, smtp_port, smtp_user, (smtp_pass is not null) as has_password,
  active, last_used_at, created_by, created, updated`;

function toAccount(r: Record<string, any>): MailAccount {
  return {
    id: r.id,
    authType: r.auth_type,
    label: r.label,
    fromName: r.from_name ?? null,
    fromEmail: r.from_email,
    smtpHost: r.smtp_host ?? null,
    smtpPort: r.smtp_port ?? null,
    smtpUser: r.smtp_user ?? null,
    hasPassword: !!r.has_password,
    active: !!r.active,
    lastUsedAt: r.last_used_at ? iso(r.last_used_at) : null,
    createdBy: r.created_by ?? null,
    created: iso(r.created),
    updated: iso(r.updated),
  };
}

/** A stored row (with its encrypted secrets) → what the provider sends with. */
export function senderOf(r: Record<string, any>): SenderAccount {
  if (r.auth_type === "oauth_google") {
    const token = r.google_refresh_token ? decrypt(r.google_refresh_token) : null;
    if (!token) throw new MailboxUnreadable(r.label);
    return { kind: "oauth_google", fromName: r.from_name ?? null, fromEmail: r.from_email, refreshToken: token };
  }
  const pass = r.smtp_pass ? decrypt(r.smtp_pass) : null;
  if (r.smtp_pass && pass === null) throw new MailboxUnreadable(r.label);
  return {
    kind: "smtp",
    fromName: r.from_name ?? null,
    fromEmail: r.from_email,
    host: r.smtp_host ?? "",
    port: r.smtp_port ?? 587,
    user: r.smtp_user ?? null,
    pass,
  };
}

/** The mailbox in web/.env (SMTP_HOST…), used when no mail account is active. Null when it isn't set. */
export function envSender(): (SenderAccount & { label: string }) | null {
  const s = config.smtp;
  if (!s.host) return null;
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(s.from);
  const fromEmail = (m ? m[2] : s.from || s.user).trim();
  if (!fromEmail) return null;
  return {
    kind: "smtp",
    label: "Server default (SMTP_HOST)",
    fromName: m ? m[1].trim() || null : null,
    fromEmail,
    host: s.host,
    port: s.port || 587,
    user: s.user || null,
    pass: s.pass || null,
  };
}

export class MailAccountStore {
  constructor(private readonly db: Db) {}

  async list(): Promise<MailAccount[]> {
    return (await this.db.query(`select ${COLS} from mail_accounts order by created`)).map(toAccount);
  }

  async get(id: string): Promise<MailAccount | undefined> {
    if (!isUuid(id)) return undefined;
    const [r] = await this.db.query(`select ${COLS} from mail_accounts where id = $1`, [id]);
    return r ? toAccount(r) : undefined;
  }

  /** Active mailboxes, for the routing rule's sender drop-down. */
  async activeOptions(): Promise<Pick<MailAccount, "id" | "label" | "fromEmail" | "authType">[]> {
    const rows = await this.db.query("select id, label, from_email, auth_type from mail_accounts where active order by label");
    return rows.map((r) => ({ id: r.id, label: r.label, fromEmail: r.from_email, authType: r.auth_type }));
  }

  async createSmtp(a: SmtpIn, by: string): Promise<MailAccount> {
    const [r] = await this.db.query(
      `insert into mail_accounts (auth_type, label, from_name, from_email, smtp_host, smtp_port, smtp_user, smtp_pass, created_by)
       values ('smtp', $1, $2, $3, $4, $5, $6, $7, $8) returning ${COLS}`,
      [a.label, a.fromName, a.fromEmail.toLowerCase(), a.smtpHost, a.smtpPort, a.smtpUser, a.smtpPass ? encrypt(a.smtpPass) : null, by],
    );
    return toAccount(r);
  }

  /** SMTP: every field (a blank password keeps the stored one). Google: only the label. */
  async update(id: string, a: Partial<SmtpIn>): Promise<MailAccount | undefined> {
    const current = await this.get(id);
    if (!current) return undefined;
    if (current.authType === "oauth_google") {
      const [r] = await this.db.query(`update mail_accounts set label = $2, updated = now() where id = $1 returning ${COLS}`, [
        id,
        a.label ?? current.label,
      ]);
      return toAccount(r);
    }
    const [r] = await this.db.query(
      `update mail_accounts set label = $2, from_name = $3, from_email = $4, smtp_host = $5, smtp_port = $6, smtp_user = $7,
         smtp_pass = coalesce($8, smtp_pass), updated = now()
       where id = $1 returning ${COLS}`,
      [
        id,
        a.label ?? current.label,
        a.fromName === undefined ? current.fromName : a.fromName,
        (a.fromEmail ?? current.fromEmail).toLowerCase(),
        a.smtpHost ?? current.smtpHost,
        a.smtpPort ?? current.smtpPort,
        a.smtpUser === undefined ? current.smtpUser : a.smtpUser,
        a.smtpPass ? encrypt(a.smtpPass) : null,
      ],
    );
    return toAccount(r);
  }

  async setActive(id: string, active: boolean): Promise<boolean> {
    if (!isUuid(id)) return false;
    return (await this.db.query("update mail_accounts set active = $2, updated = now() where id = $1 returning id", [id, active])).length > 0;
  }

  async delete(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    return (await this.db.query("delete from mail_accounts where id = $1 returning id", [id])).length > 0;
  }

  /** Google connect: a Gmail address already connected is updated (new token, active again), not added twice. */
  async upsertGoogle(email: string, refreshToken: string, by: string): Promise<MailAccount> {
    const enc = encrypt(refreshToken);
    const [r] = await this.db.query(
      `insert into mail_accounts (auth_type, label, from_email, google_refresh_token, created_by)
       values ('oauth_google', $1, $1, $2, $3)
       on conflict (lower(from_email)) where auth_type = 'oauth_google'
       do update set google_refresh_token = excluded.google_refresh_token, active = true, updated = now()
       returning ${COLS}`,
      [email.toLowerCase(), enc, by],
    );
    return toAccount(r);
  }

  /** The stored row with its secrets, for sending and testing only. */
  private async row(id: string, activeOnly: boolean) {
    if (!isUuid(id)) return undefined;
    const [r] = await this.db.query(`select * from mail_accounts where id = $1 ${activeOnly ? "and active" : ""}`, [id]);
    return r;
  }

  /** Test connection: logs in to the mail server without sending anything. */
  async test(id: string): Promise<void> {
    const r = await this.row(id, false);
    if (!r) throw new Error("No such mail account.");
    await mailProvider().verify(senderOf(r));
  }

  /**
   * The mailbox to send from: the pinned one (a routing rule's, still active), without touching the rotation; else
   * the active one used longest ago (one atomic update, marked as used now); else the one in web/.env.
   */
  async pick(pinnedId?: string | null): Promise<{ id: string | null; label: string; sender: SenderAccount }> {
    if (pinnedId) {
      const r = await this.row(pinnedId, true);
      if (r) return { id: r.id, label: r.label, sender: senderOf(r) };
    }
    const [r] = await this.db.query(
      `update mail_accounts set last_used_at = now()
       where id = (select id from mail_accounts where active order by last_used_at nulls first, created limit 1 for update skip locked)
       returning *`,
    );
    if (r) return { id: r.id, label: r.label, sender: senderOf(r) };
    const env = envSender();
    if (env) return { id: null, label: env.label, sender: env };
    throw new NoMailAccount();
  }
}

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

// ---------- Google connect (OAuth) ----------

const STATE_PURPOSE = "mail_account_google_oauth";
const STATE_MINUTES = 10;

/** A signed state (HMAC, like the login sessions): who started the connect, for what, until when. */
/**
 * The same Google redirect serves two purposes: an admin connecting a system mailbox (STATE_PURPOSE) and a user
 * connecting the Gmail their template emails go from (USER_GMAIL_PURPOSE, from the web portal).
 */
export const USER_GMAIL_PURPOSE = "user_gmail_oauth";

export function signState(username: string, secret: string, now = Date.now(), purpose = STATE_PURPOSE): string {
  const body = Buffer.from(JSON.stringify({ u: username, p: purpose, exp: now + STATE_MINUTES * 60_000 })).toString("base64url");
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}

/** The username in a valid, unexpired state, or null. */
export function readState(state: string, secret: string, now = Date.now(), purpose = STATE_PURPOSE): string | null {
  const [body, sig] = state.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", secret).update(body).digest();
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as { u?: string; p?: string; exp?: number };
    return p.p === purpose && typeof p.u === "string" && typeof p.exp === "number" && p.exp > now ? p.u : null;
  } catch {
    return null;
  }
}

export function redirectUri(origin: string): string {
  return config.googleOauthRedirectUri || `${origin}/admin/api/mail-accounts/oauth/google/callback`;
}

/** Google's consent page: full mail access (needed to send over SMTP with XOAUTH2), offline, always asking. */
export function consentUrl(state: string, origin: string, scopes: readonly string[] = GOOGLE_MAIL_SCOPES): string {
  if (!config.google.webClientId || !config.google.clientSecret)
    throw new Error("Set up the Google web client first: Settings → API keys → Google (client ID and secret).");
  const q = new URLSearchParams({
    client_id: config.google.webClientId,
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: scopes.join(" "),
    access_type: "offline",
    // consent: Google gives a refresh token on every connect; select_account: the admin can pick another mailbox.
    prompt: "consent select_account",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** The code Google sent back → the Gmail address and a refresh token. */
export async function exchangeCode(code: string, origin: string, requiredScope = GOOGLE_MAIL_SCOPES[0]): Promise<{ email: string; refreshToken: string }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.google.webClientId,
      client_secret: config.google.clientSecret,
      redirect_uri: redirectUri(origin),
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !body.access_token) throw new Error(`Google didn't accept the sign-in (${body.error_description ?? body.error ?? res.status}).`);
  if (!body.scope?.split(" ").includes(requiredScope)) throw new Error("Allow NoKard to send email as this Gmail account (tick the Gmail box on Google's page).");
  if (!body.refresh_token)
    throw new Error("Google didn't give lasting access. Remove NoKard's access in that Google account (myaccount.google.com → Security → Third-party access) and connect again.");
  const info = (await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${body.access_token}` },
    signal: AbortSignal.timeout(15_000),
  }).then(
    (r) => (r.ok ? r.json() : {}),
    () => ({}),
  )) as { email?: string };
  if (!info.email) throw new Error("Google didn't say which Gmail address this is. Try again.");
  return { email: info.email, refreshToken: body.refresh_token };
}
