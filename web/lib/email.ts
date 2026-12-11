/**
 * Email templates: each user can keep up to 5. When they save a card with an email address, the best matching active
 * template is sent to that person from the user's own Gmail:
 * - "auto": right away; "scheduled": at a time of day (6 PM → cards saved today go at 6 PM, after it the next day);
 *   "manual": never on its own, only when the user sends it (Email in the chat or on the contact page);
 * - a template for the card's event wins over one for "All events"; among equals the latest-changed one; one email
 *   per card;
 * - {{name}}, {{first_name}}, {{company}}, {{designation}}, {{event}}, {{my_name}}, {{my_email}}, {{my_phone}} are
 *   filled in from the card and the user's account; attachments go with every email;
 * - up to 3 buttons (a label and a link) under the text. Their links go through this server (/email/click/…), which
 *   counts the click and sends the person on, so the report (Email templates → Clicks) shows who clicked what.
 *
 * Sending account (one per user, in gmail_accounts): Gmail or SMTP. Gmail: the app (or the web portal, through
 * Google's consent page) gets a one-time code (gmail.send permission) that the server turns into a refresh token, kept
 * encrypted. SMTP (Outlook, Zoho, company mail): host, port and login, the password encrypted. Without an account,
 * emails wait (status waiting_gmail: the name is from before SMTP) and go out once one is connected.
 * A worker (startEmailWorker, from instrumentation.ts) sends what's due every 30 seconds.
 */
import { config } from "./config";
import type { Db } from "./db";
import { iso } from "./db";
import { mailProvider } from "./mailProvider";
import { decrypt, encrypt } from "./secrets";

export const MAX_TEMPLATES = 5;
export const MAX_ATTACHMENTS = 5;
export const MAX_BUTTONS = 3;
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
  mode: "auto" | "scheduled" | "manual";
  /** "HH:MM" (24 h), for scheduled. */
  sendTime: string | null;
  tz: string;
  /** Buttons under the text: what they say and where they go (http(s), mailto: or tel:). */
  buttons: TemplateButton[];
  attachments: { id: string; filename: string; mime: string; size: number }[];
  created: string;
  updated: string;
};

export type TemplateButton = { label: string; url: string };

/** Where a user's template emails are sent from. The SMTP password is never sent back. */
export type SendingAccount = {
  kind: "gmail" | "smtp";
  email: string;
  fromName: string | null;
  connectedAt: string;
  smtp: { host: string; port: number; user: string | null } | null;
};

export type SmtpAccountIn = { fromName: string | null; fromEmail: string; host: string; port: number; user: string | null; pass: string | null };

/** buttons undefined (an app from before buttons): a change keeps the template's buttons as they are. */
export type TemplateIn = Omit<Template, "id" | "attachments" | "created" | "updated" | "buttons"> & { buttons?: TemplateButton[] };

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
  /** Its buttons: where each goes (url), the tracked link in the email (link) and how often it was clicked. */
  buttons: { label: string; url: string; link: string; clicks: number }[];
};

/** Per template: how many emails went out, and how often each button was clicked and by whom. */
export type ClickReport = {
  templateId: string;
  title: string;
  sent: number;
  /** People who clicked any button. */
  clickedBy: number;
  buttons: { label: string; url: string; clicks: number; people: number }[];
  people: {
    cardId: string;
    name: string | null;
    email: string;
    clicks: number;
    last: string;
    buttons: { label: string; clicks: number; last: string }[];
  }[];
};

/** All of the user's template emails together (every template and event, deleted templates too). */
export type OverallReport = {
  sent: number;
  /** Sent emails that had buttons (what the click rate is out of). */
  sentWithButtons: number;
  clicks: number;
  /** People who clicked any button. */
  clickedBy: number;
  /** The last 14 days, oldest first: emails sent and clicks each day (in the user's time zone). */
  days: { day: string; sent: number; clicks: number }[];
  /** The most-clicked buttons, across templates. */
  topButtons: { label: string; template: string | null; clicks: number; people: number }[];
  /** Per event the cards were saved under (null: no event), most clicks first. */
  events: { event: string | null; sent: number; sentWithButtons: number; clicks: number; clickedBy: number }[];
  /** The latest clicks. */
  recent: { cardId: string; name: string | null; email: string; label: string; template: string | null; at: string }[];
};

/** Old time zone names some systems still report, and their names today. */
export const OLD_ZONE_NAMES: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Dacca": "Asia/Dhaka",
  "Asia/Thimbu": "Asia/Thimphu",
  "Asia/Ulan_Bator": "Asia/Ulaanbaatar",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Pacific/Truk": "Pacific/Chuuk",
  "Pacific/Ponape": "Pacific/Pohnpei",
};

/** Zone names already found in the database (checked once each). */
const knownZones = new Set<string>(["Asia/Kolkata", "UTC"]);

/** The link in an email for its button n: counts the click, then goes to the button's link. */
export const clickLink = (base: string, outboxId: string, n: number) => `${base}/email/click/${outboxId}/${n}`;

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

const TEMPLATE_COLS = "id, title, subject, body, active, event, mode, send_time, tz, buttons, created, updated";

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
    buttons: (r.buttons as TemplateButton[] | null) ?? [],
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
    buttons: ((r.buttons as TemplateButton[] | null) ?? []).map((b, i) => ({
      ...b,
      link: r.link_base ? clickLink(r.link_base as string, r.id as string, i) : b.url,
      clicks: Number((r.click_counts as Record<string, number> | null)?.[i] ?? 0),
    })),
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
      `insert into email_templates (user_id, title, subject, body, active, event, mode, send_time, tz, buttons)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning ${TEMPLATE_COLS}`,
      [userId, t.title, t.subject, t.body, t.active, t.event, t.mode, t.sendTime, t.tz, JSON.stringify(t.buttons ?? [])],
    );
    return toTemplate(r, []);
  }

  async updateTemplate(userId: string, id: string, t: TemplateIn): Promise<boolean> {
    const rows = await this.db.query(
      `update email_templates set title = $3, subject = $4, body = $5, active = $6, event = $7, mode = $8, send_time = $9,
         tz = $10, buttons = coalesce($11::jsonb, buttons), updated = now() where id = $1 and user_id = $2 returning id`,
      [id, userId, t.title, t.subject, t.body, t.active, t.event, t.mode, t.sendTime, t.tz, t.buttons ? JSON.stringify(t.buttons) : null],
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

  // ---------- Sending account (Gmail or SMTP) ----------

  /** The sending account's address (any kind), or null: the app calls it "gmail", from before SMTP. */
  async gmail(userId: string): Promise<{ email: string; connectedAt: string } | null> {
    const a = await this.account(userId);
    return a ? { email: a.email, connectedAt: a.connectedAt } : null;
  }

  async account(userId: string): Promise<SendingAccount | null> {
    const [r] = await this.db.query(
      "select kind, email, from_name, connected_at, smtp_host, smtp_port, smtp_user from gmail_accounts where user_id = $1",
      [userId],
    );
    if (!r) return null;
    const smtp = r.kind === "smtp";
    return {
      kind: smtp ? "smtp" : "gmail",
      email: r.email,
      fromName: r.from_name ?? null,
      connectedAt: iso(r.connected_at),
      smtp: smtp ? { host: r.smtp_host ?? "", port: r.smtp_port ?? 587, user: r.smtp_user ?? null } : null,
    };
  }

  /** The stored (encrypted) refresh token and the kind, to revoke a Gmail one at Google on disconnect. */
  async gmailToken(userId: string): Promise<{ kind: string; refresh_token: string | null }[]> {
    return this.db.query("select kind, refresh_token from gmail_accounts where user_id = $1", [userId]);
  }

  /** Saves the Gmail connection (replacing an SMTP one); emails that were waiting for it go out now (or at their time). */
  async connectGmail(userId: string, email: string, refreshToken: string) {
    await this.db.query(
      `insert into gmail_accounts (user_id, kind, email, refresh_token, connected_at) values ($1, 'gmail', $2, $3, now())
       on conflict (user_id) do update set kind = 'gmail', email = excluded.email, refresh_token = excluded.refresh_token,
         from_name = null, smtp_host = null, smtp_port = null, smtp_user = null, smtp_pass = null, connected_at = now()`,
      [userId, email, encrypt(refreshToken)],
    );
    accessTokens.delete(userId);
    await this.resumeWaiting(userId);
  }

  /** The stored SMTP password (decrypted), to keep it when the user saves the account again without retyping it. */
  async smtpPassword(userId: string): Promise<string | null> {
    const [r] = await this.db.query("select smtp_pass from gmail_accounts where user_id = $1 and kind = 'smtp'", [userId]);
    return r?.smtp_pass ? decrypt(r.smtp_pass) : null;
  }

  /** Saves an SMTP account (replacing a Gmail one; the caller checked the login first). Waiting emails go out. */
  async connectSmtp(userId: string, a: SmtpAccountIn) {
    await this.db.query(
      `insert into gmail_accounts (user_id, kind, email, refresh_token, from_name, smtp_host, smtp_port, smtp_user, smtp_pass, connected_at)
       values ($1, 'smtp', $2, null, $3, $4, $5, $6, $7, now())
       on conflict (user_id) do update set kind = 'smtp', email = excluded.email, refresh_token = null,
         from_name = excluded.from_name, smtp_host = excluded.smtp_host, smtp_port = excluded.smtp_port,
         smtp_user = excluded.smtp_user, smtp_pass = excluded.smtp_pass, connected_at = now()`,
      [userId, a.fromEmail, a.fromName, a.host, a.port, a.user, a.pass ? encrypt(a.pass) : null],
    );
    accessTokens.delete(userId);
    await this.resumeWaiting(userId);
  }

  private async resumeWaiting(userId: string) {
    await this.db.query(
      `update email_outbox set status = 'pending', error = null, send_at = greatest(send_at, now())
       where user_id = $1 and status = 'waiting_gmail'`,
      [userId],
    );
  }

  /** Forgets the sending account: unsent emails wait until one is connected again. */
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
         (select jsonb_agg(a.filename order by a.created) from email_attachments a where a.template_id = o.template_id) as template_files,
         (select jsonb_object_agg(x.button, x.n) from
            (select button, count(*) as n from email_clicks c where c.outbox_id = o.id group by button) x) as click_counts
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
  async queueForCard(
    user: EmailUser,
    card: { id: string; record: Record<string, string | null> },
    linkBase: string,
  ): Promise<OutboxItem | null> {
    if (!recipient(card.record)) return null;
    const event = clean(card.record.Event).toLowerCase();
    // Manual templates are only sent by hand, so they don't take the place of an automatic one either.
    const active = (await this.templates(user.id)).filter((t) => t.active && t.mode !== "manual");
    const forEvent = active.filter((t) => t.event && t.event.trim().toLowerCase() === event && event);
    const pool = forEvent.length ? forEvent : active.filter((t) => !t.event);
    const t = pool.sort((a, b) => b.updated.localeCompare(a.updated))[0];
    if (!t) return null;
    const sendAt = t.mode === "scheduled" && t.sendTime ? nextTimeOfDay(t.sendTime, t.tz) : new Date();
    return this.queue(user, card, t, sendAt, true, linkBase);
  }

  /** "Email" in the chat: sends this template to this card's person now (any template, active or not, again too). */
  async sendNow(
    user: EmailUser,
    card: { id: string; record: Record<string, string | null> },
    t: Template,
    linkBase: string,
  ): Promise<OutboxItem | null> {
    if (!recipient(card.record)) return null;
    return this.queue(user, card, t, new Date(), false, linkBase);
  }

  private async queue(
    user: EmailUser,
    card: { id: string; record: Record<string, string | null> },
    t: Template,
    sendAt: Date,
    oncePerCard: boolean,
    /** This server's public address, which the buttons' links point to. */
    linkBase: string,
  ): Promise<OutboxItem | null> {
    const me: Sender = { name: user.name?.trim() || user.username, email: user.email ?? null, phone: user.phone ?? null };
    const status = (await this.gmail(user.id)) ? "pending" : "waiting_gmail";
    const [r] = await this.db.query(
      `insert into email_outbox (user_id, template_id, card_id, to_email, to_name, subject, body, send_at, status, buttons, link_base)
       select $1, $2, $3, $4, $5, $6, $7, $8, $9, $11, $12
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
        JSON.stringify(t.buttons.map((b) => ({ label: fillIn(b.label, card.record, me), url: b.url }))),
        linkBase.replace(/\/+$/, ""),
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
        const account = await this.db.query("select * from gmail_accounts where user_id = $1", [r.user_id]);
        if (!account.length) {
          await this.db.query("update email_outbox set status = 'waiting_gmail' where id = $1", [r.id]);
          continue;
        }
        const [user] = await this.db.query("select name, username from users where id = $1", [r.user_id]);
        const files = r.template_id ? await this.attachmentData(r.template_id) : [];
        const a = account[0];
        const mail: Mail = {
          from: { name: a.from_name || user?.name || user?.username || "", email: a.email },
          to: { name: r.to_name, email: r.to_email },
          subject: r.subject,
          body: r.body,
          buttons: ((r.buttons ?? []) as TemplateButton[]).map((b, i) => ({
            label: b.label,
            href: r.link_base ? clickLink(r.link_base, r.id, i) : b.url,
          })),
          attachments: files.map((f) => ({ filename: f.filename, mime: f.mime, data: Buffer.from(f.data) })),
        };
        await (a.kind === "smtp" ? sendSmtp(a, mail) : sendGmail(r.user_id, a.refresh_token, mail));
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

  // ---------- Clicks ----------

  /**
   * Someone clicked button n in an email: writes it down (unless it was a link checker, see isBot) and returns
   * where the button goes, or null for an unknown email or button.
   */
  async recordClick(outboxId: string, n: number, userAgent: string): Promise<string | null> {
    const [r] = await this.db.query<{ url: string | null }>("select buttons -> $2::int ->> 'url' as url from email_outbox where id = $1", [
      outboxId,
      n,
    ]);
    if (!r?.url) return null;
    if (!isBot(userAgent))
      await this.db.query("insert into email_clicks (outbox_id, button, user_agent) values ($1, $2, $3)", [
        outboxId,
        n,
        userAgent.slice(0, 300) || null,
      ]);
    return r.url;
  }

  /** Every template email of the user's together: totals, the last 14 days, top buttons and the latest clicks. */
  /**
   * A time zone name this database knows (for "at time zone" in the reports). Browsers and phones may send an old
   * name (Asia/Calcutta) that Node accepts but PostgreSQL doesn't: those become today's name; anything else unknown
   * becomes India's.
   */
  private async dbZone(tz: string): Promise<string> {
    const name = OLD_ZONE_NAMES[tz] ?? tz;
    if (knownZones.has(name)) return name;
    const [r] = await this.db.query("select name from pg_timezone_names where name = $1", [name]);
    if (!r) return "Asia/Kolkata";
    knownZones.add(name);
    return name;
  }

  async overallReport(userId: string, rawTz: string): Promise<OverallReport> {
    const tz = await this.dbZone(rawTz);
    const [totals] = await this.db.query(
      `select count(*) filter (where status = 'sent')::int as sent,
         count(*) filter (where status = 'sent' and jsonb_array_length(coalesce(buttons, '[]')) > 0)::int as with_buttons,
         (select count(*)::int from email_clicks c join email_outbox o on o.id = c.outbox_id where o.user_id = $1) as clicks,
         (select count(distinct o.card_id)::int from email_clicks c join email_outbox o on o.id = c.outbox_id where o.user_id = $1)
           as clicked_by
       from email_outbox where user_id = $1`,
      [userId],
    );
    const days = await this.db.query(
      `with d as (select generate_series((now() at time zone $2)::date - 13, (now() at time zone $2)::date, '1 day')::date as day)
       select to_char(d.day, 'YYYY-MM-DD') as day,
         (select count(*)::int from email_outbox o where o.user_id = $1 and o.status = 'sent'
            and (o.sent_at at time zone $2)::date = d.day) as sent,
         (select count(*)::int from email_clicks c join email_outbox o on o.id = c.outbox_id
            where o.user_id = $1 and (c.clicked_at at time zone $2)::date = d.day) as clicks
       from d order by d.day`,
      [userId, tz],
    );
    const top = await this.db.query(
      `select o.buttons -> c.button ->> 'label' as label, t.title as template, count(*)::int as clicks,
         count(distinct o.card_id)::int as people
       from email_clicks c join email_outbox o on o.id = c.outbox_id left join email_templates t on t.id = o.template_id
       where o.user_id = $1 group by label, t.title order by clicks desc limit 5`,
      [userId],
    );
    // Each email under its card's event (as the card is now). Clicks are counted per email first, so the join to
    // the card doesn't multiply them.
    const events = await this.db.query(
      `with e as (
         select nullif(trim(c.record ->> 'Event'), '') as event, o.card_id, o.status,
           jsonb_array_length(coalesce(o.buttons, '[]')) > 0 as has_buttons,
           (select count(*)::int from email_clicks k where k.outbox_id = o.id) as clicks
         from email_outbox o left join cards c on c.id = o.card_id
         where o.user_id = $1)
       select event, count(*) filter (where status = 'sent')::int as sent,
         count(*) filter (where status = 'sent' and has_buttons)::int as with_buttons,
         coalesce(sum(clicks), 0)::int as clicks,
         count(distinct card_id) filter (where clicks > 0)::int as clicked_by
       from e group by event
       having count(*) filter (where status = 'sent') > 0 or sum(clicks) > 0
       order by clicks desc, sent desc, event nulls last`,
      [userId],
    );
    const recent = await this.db.query(
      `select o.card_id, o.to_name, o.to_email, o.buttons -> c.button ->> 'label' as label, t.title as template, c.clicked_at
       from email_clicks c join email_outbox o on o.id = c.outbox_id left join email_templates t on t.id = o.template_id
       where o.user_id = $1 order by c.clicked_at desc limit 20`,
      [userId],
    );
    return {
      sent: totals.sent,
      sentWithButtons: totals.with_buttons,
      clicks: totals.clicks,
      clickedBy: totals.clicked_by,
      days: days.map((d) => ({ day: d.day, sent: d.sent, clicks: d.clicks })),
      events: events.map((e) => ({
        event: e.event,
        sent: e.sent,
        sentWithButtons: e.with_buttons,
        clicks: e.clicks,
        clickedBy: e.clicked_by,
      })),
      topButtons: top.map((b) => ({ label: b.label ?? "Button", template: b.template, clicks: b.clicks, people: b.people })),
      recent: recent.map((r) => ({
        cardId: r.card_id,
        name: r.to_name,
        email: r.to_email,
        label: r.label ?? "Button",
        template: r.template,
        at: iso(r.clicked_at),
      })),
    };
  }

  /** The clicks report: every template of the user's, with its emails sent and its buttons' clicks. */
  async clickReport(userId: string): Promise<ClickReport[]> {
    const templates = await this.db.query(
      `select t.id, t.title, t.buttons,
         (select count(*)::int from email_outbox o where o.template_id = t.id and o.status = 'sent') as sent
       from email_templates t where t.user_id = $1 order by t.created`,
      [userId],
    );
    const clicks = await this.db.query(
      `select o.template_id, o.card_id, o.to_name, o.to_email, c.button, o.buttons -> c.button ->> 'label' as label,
         o.buttons -> c.button ->> 'url' as url, count(*)::int as clicks, max(c.clicked_at) as last
       from email_clicks c join email_outbox o on o.id = c.outbox_id
       where o.user_id = $1 and o.template_id is not null
       group by o.template_id, o.card_id, o.to_name, o.to_email, c.button, label, url`,
      [userId],
    );
    return templates.map((t) => {
      const mine = clicks.filter((c) => c.template_id === t.id);
      // The template's buttons now, then any older ones (renamed or removed since) that were clicked.
      const buttons = new Map<string, ClickReport["buttons"][number] & { cards: Set<string> }>();
      for (const b of (t.buttons ?? []) as TemplateButton[]) buttons.set(b.label, { ...b, clicks: 0, people: 0, cards: new Set() });
      const people = new Map<string, ClickReport["people"][number]>();
      for (const c of mine) {
        const label = c.label ?? `Button ${c.button + 1}`;
        const last = iso(c.last);
        const b = buttons.get(label) ?? { label, url: c.url ?? "", clicks: 0, people: 0, cards: new Set<string>() };
        b.clicks += c.clicks;
        b.cards.add(c.card_id);
        buttons.set(label, b);
        const p: ClickReport["people"][number] = people.get(c.card_id) ?? {
          cardId: c.card_id,
          name: c.to_name,
          email: c.to_email,
          clicks: 0,
          last,
          buttons: [],
        };
        p.clicks += c.clicks;
        if (last > p.last) p.last = last;
        const pb = p.buttons.find((x) => x.label === label);
        if (pb) {
          pb.clicks += c.clicks;
          if (last > pb.last) pb.last = last;
        } else p.buttons.push({ label, clicks: c.clicks, last });
        people.set(c.card_id, p);
      }
      return {
        templateId: t.id,
        title: t.title,
        sent: t.sent,
        clickedBy: people.size,
        buttons: [...buttons.values()].map(({ cards, ...b }) => ({ ...b, people: cards.size })),
        people: [...people.values()].sort((a, b) => b.last.localeCompare(a.last)),
      };
    });
  }
}

/**
 * Mail servers and chat apps open links to check or preview them; those aren't people clicking. They say so in
 * their user agent (and plain HTTP tools have no browser one).
 */
export function isBot(userAgent: string): boolean {
  return !userAgent || /bot|crawl|spider|preview|scanner|safelinks|proofpoint|mimecast|barracuda|curl|wget|python|java\/|go-http|headless/i.test(userAgent);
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
    throw new Error("Gmail sending isn't set up on the server yet (admin panel → Settings → API keys → Google).");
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
  /** Buttons under the text: what they say and the link (tracked) they open. */
  buttons?: { label: string; href: string }[];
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
/** The body as simple HTML: paragraphs, line breaks and clickable links, then the buttons (tables, for Outlook). */
const toHtml = (text: string, buttons: { label: string; href: string }[] = []) =>
  `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#1f1f1f">${escapeHtml(text)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')
    .replace(/\r?\n/g, "<br>")}</div>` +
  (buttons.length
    ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-top:18px"><tr>${buttons
        .map(
          (b) =>
            `<td style="padding:0 8px 8px 0"><a href="${escapeHtml(b.href).replace(/"/g, "&quot;")}" target="_blank" ` +
            `style="display:inline-block;background:#2563eb;color:#ffffff;font-family:Arial,sans-serif;font-size:14px;` +
            `font-weight:bold;text-decoration:none;padding:11px 20px;border-radius:8px">${escapeHtml(b.label)}</a></td>`,
        )
        .join("")}</tr></table>`
    : "");
/** The plain-text part: the text, then each button as "Label: link". */
const toText = (text: string, buttons: { label: string; href: string }[] = []) =>
  buttons.length ? `${text}\n\n${buttons.map((b) => `${b.label}: ${b.href}`).join("\n")}` : text;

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
    wrap76(Buffer.from(toText(m.body, m.buttons)).toString("base64")),
    `--${alt}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(Buffer.from(toHtml(m.body, m.buttons)).toString("base64")),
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

/** The SMTP login of a stored account row, ready for the mail library (the password decrypted). */
export function smtpSender(a: Record<string, any>) {
  const pass = a.smtp_pass ? decrypt(a.smtp_pass) : null;
  if (a.smtp_pass && pass === null) throw new GmailRevoked("The email account's password can't be read (the server's secret changed). Connect it again.");
  return {
    kind: "smtp" as const,
    fromName: a.from_name ?? null,
    fromEmail: a.email,
    host: a.smtp_host ?? "",
    port: a.smtp_port ?? 587,
    user: a.smtp_user ?? null,
    pass,
  };
}

/** Sends through the user's own SMTP server: the same email as through Gmail (text, buttons, files). */
async function sendSmtp(row: Record<string, any>, mail: Mail) {
  await mailProvider().send(smtpSender(row), {
    to: mail.to.email,
    subject: mail.subject,
    html: toHtml(mail.body, mail.buttons),
    text: toText(mail.body, mail.buttons),
    attachments: mail.attachments.map((f) => ({ filename: f.filename, content: f.data, contentType: f.mime })),
  });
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
