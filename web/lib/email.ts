/**
 * Email templates: each user can keep up to 5. When they save a card with an email address, the best matching active
 * template is sent to that person from the user's own Gmail:
 * - "auto": right away; "scheduled": at a time of day (6 PM → cards saved today go at 6 PM, after it the next day);
 * - a template for the card's event wins over one for "All events"; among equals the latest-changed one; one email
 *   per card;
 * - {{name}}, {{first_name}}, {{company}}, {{designation}}, {{event}}, {{my_name}}, {{my_email}}, {{my_phone}} are
 *   filled in from the card and the user's account; attachments go with every email.
 *
 * Gmail: the app gets a one-time code (gmail.send permission) that the server turns into a refresh token, kept
 * encrypted in gmail_accounts. Without Gmail connected, emails wait (status waiting_gmail) and go out once it is.
 * A worker (startEmailWorker, from instrumentation.ts) sends what's due every 30 seconds.
 */
import { config } from "./config";
import type { Db } from "./db";
import { iso } from "./db";
import { decrypt, encrypt } from "./secrets";

export const MAX_TEMPLATES = 5;
export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
/** All of a template's attachments together (Gmail allows 25 MB per email, base64 makes them a third bigger). */
export const MAX_TOTAL_ATTACHMENT_BYTES = 15 * 1024 * 1024;
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send";

export const VARIABLES = ["name", "first_name", "company", "designation", "event", "my_name", "my_email", "my_phone"] as const;

export type Template = {
  id: string;
  title: string;
  subject: string;
  body: string;
  active: boolean;
  /** null: all events. */
  event: string | null;
  mode: "auto" | "scheduled";
  /** "HH:MM" (24 h), for scheduled. */
  sendTime: string | null;
  tz: string;
  attachments: { id: string; filename: string; mime: string; size: number }[];
  created: string;
  updated: string;
};

export type TemplateIn = Omit<Template, "id" | "attachments" | "created" | "updated">;

export type OutboxItem = {
  id: string;
  templateId: string | null;
  templateTitle: string | null;
  cardId: string;
  toEmail: string;
  toName: string | null;
  subject: string;
  body: string;
  sendAt: string;
  status: "waiting_gmail" | "pending" | "sending" | "sent" | "failed" | "cancelled";
  error: string | null;
  sentAt: string | null;
  created: string;
  /** The Gmail address it went from (once sent). */
  fromEmail: string | null;
  /** File names: those it was sent with, or (not sent yet) the template's now. */
  attachments: string[];
};

type Sender = { name: string; email: string | null; phone: string | null };
type EmailUser = { id: string; name?: string; username: string; email?: string; phone?: string };

/** The card's email address (Email1, else Email2), or "" when it has none. */
export function recipient(record: Record<string, string | null>): string {
  const to = clean(record.Email1) || clean(record.Email2);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) ? to : "";
}

// ---------- Filling in variables ----------

const clean = (v: string | null | undefined) => (v ?? "").trim();

/** The template's text with {{variables}} filled in from the card (record) and the sender. Unknown ones are kept. */
export function fillIn(text: string, record: Record<string, string | null>, me: Sender): string {
  const name = clean(record.Name);
  const values: Record<string, string> = {
    name: name || "there",
    first_name: name.split(/\s+/)[0] || "there",
    company: clean(record.Business),
    designation: clean(record.Designation),
    event: clean(record.Event),
    my_name: me.name,
    my_email: me.email ?? "",
    my_phone: me.phone ?? "",
  };
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (whole, key: string) => values[key.toLowerCase()] ?? whole);
}

// ---------- When a scheduled email goes ----------

/** The offset of a time zone from UTC at a moment, in minutes (Asia/Kolkata → 330). */
function tzOffset(tz: string, at: Date): number {
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
        .formatToParts(at)
        .map((p) => [p.type, p.value]),
    );
    const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    return Math.round((local - at.getTime()) / 60000);
  } catch {
    return 330; // unknown zone: India
  }
}

/** The next time it's HH:MM in the time zone, from now (today if that's still ahead, else tomorrow). */
export function nextTimeOfDay(hhmm: string, tz: string, now = new Date()): Date {
  const [h, m] = hhmm.split(":").map(Number);
  const offset = tzOffset(tz, now);
  const local = new Date(now.getTime() + offset * 60000); // "local" clock read through UTC fields
  let target = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), h, m) - offset * 60000;
  if (target <= now.getTime()) target += 86400_000;
  return new Date(target);
}

// ---------- Store ----------

const TEMPLATE_COLS = "id, title, subject, body, active, event, mode, send_time, tz, created, updated";

function toTemplate(r: Record<string, unknown>, attachments: Template["attachments"]): Template {
  return {
    id: r.id as string,
    title: r.title as string,
    subject: r.subject as string,
    body: r.body as string,
    active: !!r.active,
    event: (r.event as string | null) ?? null,
    mode: r.mode as Template["mode"],
    sendTime: (r.send_time as string | null) ?? null,
    tz: r.tz as string,
    attachments,
    created: iso(r.created as Date),
    updated: iso(r.updated as Date),
  };
}

function toOutbox(r: Record<string, unknown>): OutboxItem {
  return {
    id: r.id as string,
    templateId: (r.template_id as string | null) ?? null,
    templateTitle: (r.template_title as string | null) ?? null,
    cardId: r.card_id as string,
    toEmail: r.to_email as string,
    toName: (r.to_name as string | null) ?? null,
    subject: r.subject as string,
    body: r.body as string,
    sendAt: iso(r.send_at as Date),
    status: r.status as OutboxItem["status"],
    error: (r.error as string | null) ?? null,
    sentAt: r.sent_at ? iso(r.sent_at as Date) : null,
    created: iso(r.created as Date),
    fromEmail: (r.from_email as string | null) ?? null,
    attachments: ((r.attachments ?? r.template_files ?? []) as string[]).filter(Boolean),
  };
}

export class EmailStore {
  constructor(private readonly db: Db) {}

  async templates(userId: string): Promise<Template[]> {
    const rows = await this.db.query(`select ${TEMPLATE_COLS} from email_templates where user_id = $1 order by created`, [userId]);
    const files = await this.db.query(
      `select a.id, a.template_id, a.filename, a.mime, a.size from email_attachments a
       join email_templates t on t.id = a.template_id where t.user_id = $1 order by a.created`,
      [userId],
    );
    return rows.map((r) =>
      toTemplate(
        r,
        files.filter((f) => f.template_id === r.id).map((f) => ({ id: f.id, filename: f.filename, mime: f.mime, size: f.size })),
      ),
    );
  }

  async template(userId: string, id: string): Promise<Template | undefined> {
    return (await this.templates(userId)).find((t) => t.id === id);
  }

  async createTemplate(userId: string, t: TemplateIn): Promise<Template> {
    const [r] = await this.db.query(
      `insert into email_templates (user_id, title, subject, body, active, event, mode, send_time, tz)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning ${TEMPLATE_COLS}`,
      [userId, t.title, t.subject, t.body, t.active, t.event, t.mode, t.sendTime, t.tz],
    );
    return toTemplate(r, []);
  }

  async updateTemplate(userId: string, id: string, t: TemplateIn): Promise<boolean> {
    const rows = await this.db.query(
      `update email_templates set title = $3, subject = $4, body = $5, active = $6, event = $7, mode = $8, send_time = $9,
         tz = $10, updated = now() where id = $1 and user_id = $2 returning id`,
      [id, userId, t.title, t.subject, t.body, t.active, t.event, t.mode, t.sendTime, t.tz],
    );
    // Emails not sent yet keep the text they were made with; turning a template off stops its unsent ones.
    if (rows.length && !t.active) await this.cancelUnsent(userId, id);
    return rows.length > 0;
  }

  async deleteTemplate(userId: string, id: string): Promise<boolean> {
    await this.cancelUnsent(userId, id);
    const rows = await this.db.query("delete from email_templates where id = $1 and user_id = $2 returning id", [id, userId]);
    return rows.length > 0;
  }

  private async cancelUnsent(userId: string, templateId: string) {
    await this.db.query(
      `update email_outbox set status = 'cancelled', error = 'The template was turned off or deleted.'
       where user_id = $1 and template_id = $2 and status in ('waiting_gmail', 'pending')`,
      [userId, templateId],
    );
  }

  async addAttachment(templateId: string, file: { filename: string; mime: string; data: Buffer }) {
    const [r] = await this.db.query(
      `insert into email_attachments (template_id, filename, mime, size, data) values ($1, $2, $3, $4, $5)
       returning id, filename, mime, size`,
      [templateId, file.filename, file.mime, file.data.length, file.data],
    );
    return r as Template["attachments"][number];
  }

  async removeAttachment(userId: string, templateId: string, id: string): Promise<boolean> {
    const rows = await this.db.query(
      `delete from email_attachments a using email_templates t
       where a.id = $1 and a.template_id = $2 and t.id = a.template_id and t.user_id = $3 returning a.id`,
      [id, templateId, userId],
    );
    return rows.length > 0;
  }

  private async attachmentData(templateId: string) {
    return this.db.query("select filename, mime, data from email_attachments where template_id = $1 order by created", [templateId]);
  }

  // ---------- Gmail ----------

  async gmail(userId: string): Promise<{ email: string; connectedAt: string } | null> {
    const [r] = await this.db.query("select email, connected_at from gmail_accounts where user_id = $1", [userId]);
    return r ? { email: r.email, connectedAt: iso(r.connected_at) } : null;
  }

  /** The stored (encrypted) refresh token, to revoke it at Google on disconnect. */
  async gmailToken(userId: string) {
    return this.db.query("select refresh_token from gmail_accounts where user_id = $1", [userId]);
  }

  /** Saves the Gmail connection; emails that were waiting for it go out now (or at their time). */
  async connectGmail(userId: string, email: string, refreshToken: string) {
    await this.db.query(
      `insert into gmail_accounts (user_id, email, refresh_token, connected_at) values ($1, $2, $3, now())
       on conflict (user_id) do update set email = excluded.email, refresh_token = excluded.refresh_token, connected_at = now()`,
      [userId, email, encrypt(refreshToken)],
    );
    accessTokens.delete(userId);
    await this.db.query(
      `update email_outbox set status = 'pending', error = null, send_at = greatest(send_at, now())
       where user_id = $1 and status = 'waiting_gmail'`,
      [userId],
    );
  }

  /** Forgets the Gmail connection: unsent emails wait until Gmail is connected again. */
  async disconnectGmail(userId: string, error?: string) {
    await this.db.query("delete from gmail_accounts where user_id = $1", [userId]);
    accessTokens.delete(userId);
    await this.db.query(
      `update email_outbox set status = 'waiting_gmail', error = $2 where user_id = $1 and status in ('pending', 'sending')`,
      [userId, error ?? null],
    );
  }

  // ---------- Outbox ----------

  /** The latest emails, or (with cardIds) every email for those cards. */
  async outbox(userId: string, limit = 50, cardIds?: string[]): Promise<OutboxItem[]> {
    const rows = await this.db.query(
      `select o.*, t.title as template_title,
         (select jsonb_agg(a.filename order by a.created) from email_attachments a where a.template_id = o.template_id) as template_files
       from email_outbox o left join email_templates t on t.id = o.template_id
       where o.user_id = $1 and ($3::uuid[] is null or o.card_id = any($3)) order by o.created desc limit $2`,
      [userId, cardIds ? 1000 : limit, cardIds ?? null],
    );
    return rows.map(toOutbox);
  }

  /** Stops an email that hasn't gone yet. */
  async cancel(userId: string, id: string): Promise<boolean> {
    const rows = await this.db.query(
      `update email_outbox set status = 'cancelled', error = null
       where id = $1 and user_id = $2 and status in ('waiting_gmail', 'pending', 'failed') returning id`,
      [id, userId],
    );
    return rows.length > 0;
  }

  /** Marks an email as sent by the user themselves (from their phone's mail app). */
  async markSentByHand(userId: string, id: string): Promise<boolean> {
    const rows = await this.db.query(
      `update email_outbox set status = 'sent', sent_at = now(), error = 'Sent from the phone''s mail app.'
       where id = $1 and user_id = $2 and status in ('waiting_gmail', 'pending', 'failed') returning id`,
      [id, userId],
    );
    return rows.length > 0;
  }

  /**
   * A card was saved: queues the email for it, if it has an address and an active template matches its event.
   * Once per card and template (saving the same card again doesn't send it twice). Returns what was queued, or null.
   */
  async queueForCard(user: EmailUser, card: { id: string; record: Record<string, string | null> }): Promise<OutboxItem | null> {
    if (!recipient(card.record)) return null;
    const event = clean(card.record.Event).toLowerCase();
    const active = (await this.templates(user.id)).filter((t) => t.active);
    const forEvent = active.filter((t) => t.event && t.event.trim().toLowerCase() === event && event);
    const pool = forEvent.length ? forEvent : active.filter((t) => !t.event);
    const t = pool.sort((a, b) => b.updated.localeCompare(a.updated))[0];
    if (!t) return null;
    const sendAt = t.mode === "scheduled" && t.sendTime ? nextTimeOfDay(t.sendTime, t.tz) : new Date();
    return this.queue(user, card, t, sendAt, true);
  }

  /** "Email" in the chat: sends this template to this card's person now (any template, active or not, again too). */
  async sendNow(user: EmailUser, card: { id: string; record: Record<string, string | null> }, t: Template): Promise<OutboxItem | null> {
    if (!recipient(card.record)) return null;
    return this.queue(user, card, t, new Date(), false);
  }

  private async queue(
    user: EmailUser,
    card: { id: string; record: Record<string, string | null> },
    t: Template,
    sendAt: Date,
    oncePerCard: boolean,
  ): Promise<OutboxItem | null> {
    const me: Sender = { name: user.name?.trim() || user.username, email: user.email ?? null, phone: user.phone ?? null };
    const status = (await this.gmail(user.id)) ? "pending" : "waiting_gmail";
    const [r] = await this.db.query(
      `insert into email_outbox (user_id, template_id, card_id, to_email, to_name, subject, body, send_at, status)
       select $1, $2, $3, $4, $5, $6, $7, $8, $9
       where not ($10::boolean and exists (select 1 from email_outbox where card_id = $3 and template_id = $2))
       returning *`,
      [
        user.id,
        t.id,
        card.id,
        recipient(card.record),
        clean(card.record.Name) || null,
        fillIn(t.subject, card.record, me),
        fillIn(t.body, card.record, me),
        sendAt,
        status,
        oncePerCard,
      ],
    );
    if (r && status === "pending" && sendAt.getTime() <= Date.now()) kickWorker();
    return r ? toOutbox({ ...r, template_title: t.title }) : null;
  }

  // ---------- Sending (the worker) ----------

  /** Sends the emails that are due. Returns how many went out. */
  async sendDue(): Promise<number> {
    // Ones stuck in "sending" (the server stopped mid-send) are tried again.
    await this.db.query(
      "update email_outbox set status = 'pending' where status = 'sending' and send_at < now() - interval '10 minutes'",
    );
    const due = await this.db.query(
      `update email_outbox set status = 'sending', attempts = attempts + 1
       where id in (select id from email_outbox where status = 'pending' and send_at <= now()
                    order by send_at limit 20 for update skip locked)
       returning *`,
    );
    let sent = 0;
    for (const r of due) {
      try {
        const account = await this.db.query("select email, refresh_token from gmail_accounts where user_id = $1", [r.user_id]);
        if (!account.length) {
          await this.db.query("update email_outbox set status = 'waiting_gmail' where id = $1", [r.id]);
          continue;
        }
        const [user] = await this.db.query("select name, username from users where id = $1", [r.user_id]);
        const files = r.template_id ? await this.attachmentData(r.template_id) : [];
        await sendGmail(r.user_id, account[0].refresh_token, {
          from: { name: user?.name || user?.username || "", email: account[0].email },
          to: { name: r.to_name, email: r.to_email },
          subject: r.subject,
          body: r.body,
          attachments: files.map((f) => ({ filename: f.filename, mime: f.mime, data: Buffer.from(f.data) })),
        });
        await this.db.query(
          "update email_outbox set status = 'sent', sent_at = now(), error = null, from_email = $2, attachments = $3 where id = $1",
          [r.id, account[0].email, JSON.stringify(files.map((f) => f.filename))],
        );
        sent++;
      } catch (e) {
        const message = (e as Error).message;
        if (e instanceof GmailRevoked) {
          await this.disconnectGmail(r.user_id, message);
          continue;
        }
        // Up to 3 tries, 5 minutes apart.
        const final = r.attempts >= 3;
        await this.db.query(
          `update email_outbox set status = $2, error = $3, send_at = case when $2 = 'pending' then now() + interval '5 minutes' else send_at end
           where id = $1`,
          [r.id, final ? "failed" : "pending", message.slice(0, 500)],
        );
        console.warn(`Email ${r.id} to ${r.to_email}: ${message}`);
      }
    }
    return sent;
  }
}

// ---------- Gmail API ----------

export class GmailRevoked extends Error {}

/** Access tokens (an hour each), per user, so a batch doesn't ask Google for one per email. */
const accessTokens = new Map<string, { token: string; until: number }>();

async function accessToken(userId: string, encryptedRefresh: string): Promise<string> {
  const cached = accessTokens.get(userId);
  if (cached && cached.until > Date.now()) return cached.token;
  const refresh = decrypt(encryptedRefresh);
  if (!refresh) throw new GmailRevoked("The Gmail connection can't be read (the server's secret changed). Connect Gmail again.");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.google.webClientId,
      client_secret: config.google.clientSecret,
      refresh_token: refresh,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !body.access_token) {
    if (body.error === "invalid_grant") throw new GmailRevoked("Gmail access was removed or expired. Connect Gmail again.");
    throw new Error(`Google refused the Gmail sign-in (${body.error ?? res.status}).`);
  }
  accessTokens.set(userId, { token: body.access_token, until: Date.now() + ((body.expires_in ?? 3600) - 120) * 1000 });
  return body.access_token;
}

/** A sign-in code from the app (gmail.send) → the refresh token and the Gmail address. */
export async function exchangeGmailCode(code: string): Promise<{ email: string; refreshToken: string }> {
  if (!config.google.webClientId || !config.google.clientSecret)
    throw new Error("Gmail sending isn't set up on the server yet (admin panel → Plans → Settings → API keys → Google).");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.google.webClientId,
      client_secret: config.google.clientSecret,
      grant_type: "authorization_code",
      redirect_uri: "",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as {
    refresh_token?: string;
    access_token?: string;
    id_token?: string;
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !body.access_token) throw new Error(`Google didn't accept the Gmail sign-in (${body.error_description ?? body.error ?? res.status}).`);
  if (!body.scope?.split(" ").includes(GMAIL_SCOPE)) throw new Error("Allow NoKard to send email from your Gmail to use templates.");
  if (!body.refresh_token) throw new Error("Google didn't give lasting access. Disconnect NoKard in your Google account settings and connect again.");
  // The address: from the ID token (it came straight from Google over HTTPS, so its payload can be read as is).
  let email = "";
  try {
    email = JSON.parse(Buffer.from((body.id_token ?? "").split(".")[1] ?? "", "base64url").toString()).email ?? "";
  } catch {}
  if (!email) {
    const info: { email?: string } = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${body.access_token}` },
    }).then((r) => (r.ok ? r.json() : {}), () => ({}));
    email = info.email ?? "";
  }
  if (!email) throw new Error("Google didn't say which Gmail address this is. Try again.");
  return { email, refreshToken: body.refresh_token };
}

/** Forgets a refresh token at Google too (on disconnect). Errors are ignored. */
export async function revokeGmail(encryptedRefresh: string) {
  const token = decrypt(encryptedRefresh);
  if (!token) return;
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: "POST" }).catch(() => {});
}

type Mail = {
  from: { name: string; email: string };
  to: { name: string | null; email: string };
  subject: string;
  body: string;
  attachments: { filename: string; mime: string; data: Buffer }[];
};

/** "=?UTF-8?B?…?=" when a header has non-ASCII text. */
const header = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString("base64")}?=`);
/** "Asha Patel" <asha@x.com>, or the encoded form for a name in another script. */
function address(name: string | null, email: string): string {
  const n = (name ?? "").replace(/["\\\r\n]/g, "").trim();
  if (!n) return email;
  return /^[\x20-\x7e]*$/.test(n) ? `"${n}" <${email}>` : `${header(n)} <${email}>`;
}
const wrap76 = (b64: string) => b64.replace(/.{76}/g, "$&\r\n");
const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** The body as simple HTML: paragraphs, line breaks and clickable links. */
const toHtml = (text: string) =>
  `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#1f1f1f">${escapeHtml(text)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')
    .replace(/\r?\n/g, "<br>")}</div>`;

export function buildMime(m: Mail): string {
  const mixed = `nokard-mixed-${Math.random().toString(36).slice(2)}`;
  const alt = `nokard-alt-${Math.random().toString(36).slice(2)}`;
  const lines = [
    `From: ${address(m.from.name, m.from.email)}`,
    `To: ${address(m.to.name, m.to.email)}`,
    `Subject: ${header(m.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
    "",
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    "",
    `--${alt}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(Buffer.from(m.body).toString("base64")),
    `--${alt}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(Buffer.from(toHtml(m.body)).toString("base64")),
    `--${alt}--`,
  ];
  for (const a of m.attachments) {
    const name = header(a.filename.replace(/["\r\n]/g, ""));
    lines.push(
      `--${mixed}`,
      `Content-Type: ${a.mime}; name="${name}"`,
      `Content-Disposition: attachment; filename="${name}"`,
      "Content-Transfer-Encoding: base64",
      "",
      wrap76(a.data.toString("base64")),
    );
  }
  lines.push(`--${mixed}--`, "");
  return lines.join("\r\n");
}

async function sendGmail(userId: string, encryptedRefresh: string, mail: Mail) {
  const token = await accessToken(userId, encryptedRefresh);
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: Buffer.from(buildMime(mail)).toString("base64url") }),
    signal: AbortSignal.timeout(60_000),
  });
  if (res.ok) return;
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; status?: string } };
  if (res.status === 401) {
    accessTokens.delete(userId);
    throw new Error("Gmail sign-in expired; trying again.");
  }
  if (res.status === 403 && /insufficient|scope/i.test(body.error?.message ?? ""))
    throw new GmailRevoked("NoKard isn't allowed to send from this Gmail any more. Connect Gmail again.");
  throw new Error(`Gmail didn't send it: ${body.error?.message ?? res.status}`);
}

// ---------- Worker ----------

const worker = globalThis as { __nokardEmailWorker?: ReturnType<typeof setInterval>; __nokardEmailKick?: () => void };

/** Asks the worker to look now (an "auto" email was just queued). */
export function kickWorker() {
  worker.__nokardEmailKick?.();
}

/** Starts the worker unless it's already running in this server. */
export function ensureEmailWorker(store: EmailStore, beforeRun: () => Promise<void>) {
  if (!worker.__nokardEmailWorker) startEmailWorker(store, beforeRun);
}

/** Every 30 s, sends what's due. Started once per server (instrumentation.ts). */
export function startEmailWorker(store: EmailStore, beforeRun: () => Promise<void>) {
  if (worker.__nokardEmailWorker) clearInterval(worker.__nokardEmailWorker);
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await beforeRun();
      const n = await store.sendDue();
      if (n) console.log(`Emails: sent ${n}`);
    } catch (e) {
      console.warn(`Email worker: ${(e as Error).message}`);
    } finally {
      running = false;
    }
  };
  worker.__nokardEmailKick = () => void run();
  worker.__nokardEmailWorker = setInterval(run, 30_000);
  void run();
}
