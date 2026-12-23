/**
 * Sending system email. Every email goes through routeAndSend:
 *
 *   feature code (template + values → subject, html; tagged with a category)
 *     → routeAndSend: finds the active routing rule for the category, works out the sender and the send time;
 *       due now → sendEmail; later → mail_scheduled (the worker sends it when due)
 *     → sendEmail: picks the mailbox (the caller's choice, the rule's, else round-robin, else web/.env) and wraps the
 *       HTML in the layout
 *     → provider (lib/mailProvider.ts) sends it
 *   and every attempt, sent or failed, is one row in mail_logs.
 *
 * Routing rules are optional: without one an email goes right away through the round-robin. A rule whose mailbox
 * was turned off or deleted falls back to the round-robin; it never stops an email.
 */
import { z } from "zod";
import { type Db, isDuplicate, iso } from "./db";
import { nextTimeOfDay } from "./email";
import { envSender, type MailAccountStore, isUuid } from "./mailAccounts";
import { type Attachment, mailProvider } from "./mailProvider";
import { CATEGORIES, CATEGORY_VALUES, type Category, type Timing, htmlToText, wrapLayout } from "./mailShared";

/** Failed emails keep what's needed to send them again, unless their files are bigger than this. */
const MAX_RESEND_ATTACHMENTS = 8 * 1024 * 1024;

export class MailError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// ---------- Routing rules ----------

export type RoutingRule = {
  id: string;
  eventType: Category;
  mailAccountId: string | null;
  /** The mailbox as it is now (null: deleted since). */
  mailAccount: { label: string; fromEmail: string; active: boolean } | null;
  timing: Timing;
  active: boolean;
  createdBy: string | null;
  created: string;
  updated: string;
};

export const TimingIn = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("immediate") }),
  z.object({ mode: z.literal("delay_after_event"), delayMinutes: z.number().int().min(1).max(60 * 24 * 60) }),
  z.object({
    mode: z.literal("fixed_time_of_day"),
    sendHour: z.number().int().min(0).max(23),
    sendMinute: z.number().int().min(0).max(59),
    tz: z.string().max(60).default("Asia/Kolkata"),
  }),
  z.object({
    mode: z.literal("relative_to_date"),
    offsetDays: z.number().int().min(0).max(365),
    direction: z.enum(["before", "after"], { message: "Choose before or after." }),
  }),
]);

export const RuleIn = z.object({
  eventType: z.string(),
  mailAccountId: z.string(),
  timing: TimingIn.default({ mode: "immediate" }),
  active: z.boolean().default(true),
});

const validTz = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** When an email should go out under this timing. */
export function sendTime(t: Timing, now: Date, referenceDate?: Date | string | null): Date {
  switch (t.mode) {
    case "immediate":
      return now;
    case "delay_after_event":
      return new Date(now.getTime() + t.delayMinutes * 60_000);
    case "fixed_time_of_day":
      return nextTimeOfDay(`${t.sendHour}:${String(t.sendMinute).padStart(2, "0")}`, t.tz || "Asia/Kolkata", now);
    case "relative_to_date": {
      // No (valid) date to count from: send now rather than drop the email.
      const ref = referenceDate ? new Date(referenceDate) : null;
      if (!ref || isNaN(ref.getTime())) return now;
      const at = new Date(ref.getTime() + (t.direction === "before" ? -1 : 1) * t.offsetDays * 86400_000);
      return at > now ? at : now;
    }
  }
}

// ---------- Logs ----------

export type MailLog = {
  id: string;
  eventType: string;
  mailAccountId: string | null;
  mailAccountLabel: string | null;
  mailAccountFromEmail: string | null;
  to: string;
  subject: string;
  status: "sent" | "failed";
  messageId: string | null;
  error: string | null;
  sentAt: string;
  scheduledEmailId: string | null;
  sentBy: string | null;
  username: string | null;
  paymentId: string | null;
  templateId: string | null;
  hasResendPayload: boolean;
  resentFromLogId: string | null;
  resentLogId: string | null;
  resentAt: string | null;
};

const LOG_COLS = `id, event_type, mail_account_id, mail_account_label, mail_account_from_email, to_email, subject, status, message_id, error,
  sent_at, scheduled_email_id, sent_by, username, payment_id, template_id, has_resend_payload, resent_from_log_id, resent_log_id, resent_at`;

function toLog(r: Record<string, any>): MailLog {
  return {
    id: r.id,
    eventType: r.event_type,
    mailAccountId: r.mail_account_id ?? null,
    mailAccountLabel: r.mail_account_label ?? null,
    mailAccountFromEmail: r.mail_account_from_email ?? null,
    to: r.to_email,
    subject: r.subject,
    status: r.status,
    messageId: r.message_id ?? null,
    error: r.error ?? null,
    sentAt: iso(r.sent_at),
    scheduledEmailId: r.scheduled_email_id ?? null,
    sentBy: r.sent_by ?? null,
    username: r.username ?? null,
    paymentId: r.payment_id ?? null,
    templateId: r.template_id ?? null,
    hasResendPayload: !!r.has_resend_payload,
    resentFromLogId: r.resent_from_log_id ?? null,
    resentLogId: r.resent_log_id ?? null,
    resentAt: r.resent_at ? iso(r.resent_at) : null,
  };
}

export type LogFilter = {
  /** Only the emails sent to this user (a role that sees only its own data). */
  username?: string;
  status?: "sent" | "failed";
  eventType?: string;
  /** Matches the address, subject or username. */
  q?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
};

export type Scheduled = {
  id: string;
  eventType: string;
  to: string;
  subject: string;
  sendAt: string;
  status: "pending" | "sending" | "sent" | "failed";
  error: string | null;
  mailAccountId: string | null;
  username: string | null;
  created: string;
};

// ---------- Sending ----------

export type RouteInput = {
  eventType: Category;
  to: string;
  subject: string;
  /** The body (not yet in the layout). */
  html: string;
  cc?: string | null;
  bcc?: string | null;
  replyTo?: string | null;
  attachments?: Attachment[];
  context?: { referenceDate?: Date | string | null };
  /** The calling feature's choice of mailbox: wins over the routing rule. */
  preferredMailAccountId?: string | null;
  /** Links from the log back to what caused the email. */
  links?: { username?: string | null; paymentId?: string | null; templateId?: string | null };
  sentBy?: string | null;
};

export type RouteResult =
  | { status: "sent"; success: true; messageId: string; account: { id: string | null; label: string; fromEmail: string } }
  | { status: "scheduled"; scheduled: Scheduled };

type StoredAttachment = { filename: string; contentType: string; content: string };
const store = (a: Attachment[] = []): StoredAttachment[] =>
  a.map((x) => ({ filename: x.filename, contentType: x.contentType, content: x.content.toString("base64") }));
const restore = (a: StoredAttachment[] | null | undefined): Attachment[] =>
  (a ?? []).map((x) => ({ filename: x.filename, contentType: x.contentType, content: Buffer.from(x.content, "base64") }));

export class MailService {
  constructor(
    private readonly db: Db,
    readonly accounts: MailAccountStore,
  ) {}

  // ---------- Rules ----------

  async rules(): Promise<RoutingRule[]> {
    const rows = await this.db.query(
      `select r.*, a.label as account_label, a.from_email as account_email, a.active as account_active
       from mail_routing_rules r left join mail_accounts a on a.id = r.mail_account_id order by r.created`,
    );
    return rows.map((r) => ({
      id: r.id,
      eventType: r.event_type,
      mailAccountId: r.mail_account_id ?? null,
      mailAccount: r.account_label ? { label: r.account_label, fromEmail: r.account_email, active: !!r.account_active } : null,
      timing: r.timing,
      active: !!r.active,
      createdBy: r.created_by ?? null,
      created: iso(r.created),
      updated: iso(r.updated),
    }));
  }

  /** Checks a rule (400 with what's wrong) before it's saved. */
  private async checkRule(input: unknown) {
    const parsed = RuleIn.safeParse(input);
    if (!parsed.success) throw new MailError(400, parsed.error.issues[0]?.message ?? "Invalid rule.");
    const r = parsed.data;
    if (!(CATEGORY_VALUES as string[]).includes(r.eventType))
      throw new MailError(400, `Unknown category "${r.eventType}". Allowed: ${CATEGORY_VALUES.join(", ")}.`);
    const account = await this.accounts.get(r.mailAccountId);
    if (!account) throw new MailError(400, "Choose a mail account to send from.");
    if (!account.active) throw new MailError(400, `The mail account "${account.label}" is turned off. Turn it on, or choose another.`);
    if (r.timing.mode === "fixed_time_of_day" && !validTz(r.timing.tz)) throw new MailError(400, `Unknown time zone "${r.timing.tz}".`);
    return r as typeof r & { eventType: Category };
  }

  async createRule(input: unknown, by: string): Promise<string> {
    const r = await this.checkRule(input);
    try {
      const [row] = await this.db.query(
        `insert into mail_routing_rules (event_type, mail_account_id, timing, active, created_by) values ($1, $2, $3, $4, $5) returning id`,
        [r.eventType, r.mailAccountId, JSON.stringify(r.timing), r.active, by],
      );
      return row.id;
    } catch (e) {
      if (isDuplicate(e)) throw new MailError(409, `There's already a rule for "${CATEGORIES.find((c) => c.value === r.eventType)?.label}". Edit that one instead.`);
      throw e;
    }
  }

  async updateRule(id: string, input: unknown): Promise<boolean> {
    if (!isUuid(id)) return false;
    const r = await this.checkRule(input);
    try {
      const rows = await this.db.query(
        `update mail_routing_rules set event_type = $2, mail_account_id = $3, timing = $4, active = $5, updated = now() where id = $1 returning id`,
        [id, r.eventType, r.mailAccountId, JSON.stringify(r.timing), r.active],
      );
      return rows.length > 0;
    } catch (e) {
      if (isDuplicate(e)) throw new MailError(409, `There's already a rule for "${CATEGORIES.find((c) => c.value === r.eventType)?.label}".`);
      throw e;
    }
  }

  async setRuleActive(id: string, active: boolean): Promise<boolean> {
    if (!isUuid(id)) return false;
    return (await this.db.query("update mail_routing_rules set active = $2, updated = now() where id = $1 returning id", [id, active])).length > 0;
  }

  async deleteRule(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    return (await this.db.query("delete from mail_routing_rules where id = $1 returning id", [id])).length > 0;
  }

  private async activeRule(eventType: string) {
    const [r] = await this.db.query("select id, mail_account_id, timing from mail_routing_rules where event_type = $1 and active", [eventType]);
    return r as { id: string; mail_account_id: string | null; timing: Timing } | undefined;
  }

  // ---------- Sending ----------

  /** Sends now from the chosen mailbox (or the rotation), in the layout. */
  async sendEmail(
    m: Pick<RouteInput, "to" | "cc" | "bcc" | "replyTo" | "subject" | "html" | "attachments">,
    pinnedAccountId?: string | null,
  ): Promise<{ messageId: string; account: { id: string | null; label: string; fromEmail: string } }> {
    const picked = await this.accounts.pick(pinnedAccountId);
    const html = wrapLayout(m.html);
    const account = { id: picked.id, label: picked.label, fromEmail: picked.sender.fromEmail };
    try {
      const { messageId } = await mailProvider().send(picked.sender, {
        to: m.to,
        cc: m.cc,
        bcc: m.bcc,
        replyTo: m.replyTo,
        subject: m.subject,
        html,
        text: htmlToText(html),
        attachments: m.attachments,
      });
      return { messageId, account };
    } catch (e) {
      throw Object.assign(e as Error, { account });
    }
  }

  /** Whether there is a mailbox to send from. */
  async canSend(): Promise<boolean> {
    return (await this.accounts.activeOptions()).length > 0 || !!envSender();
  }

  /** Sends at once, whatever the routing rule's timing says: a login code is no use later. */
  async sendNow(input: RouteInput): Promise<void> {
    await this.deliver(input, null);
  }

  /**
   * The one way the app sends system email: finds the rule, works out the sender and the time, then sends now (and
   * logs it) or queues it. On failure the log row is written, then the error is thrown again.
   */
  async routeAndSend(input: RouteInput, now = new Date()): Promise<RouteResult> {
    const rule = await this.activeRule(input.eventType);
    const at = rule ? sendTime(rule.timing, now, input.context?.referenceDate) : now;
    const pinned = input.preferredMailAccountId || rule?.mail_account_id || null;
    if (at.getTime() > now.getTime() + 30_000) {
      const [r] = await this.db.query(
        `insert into mail_scheduled (event_type, rule_id, mail_account_id, to_email, subject, html, cc, bcc, reply_to, attachments, send_at,
           username, payment_id, template_id, sent_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) returning *`,
        [
          input.eventType,
          rule?.id ?? null,
          pinned,
          input.to,
          input.subject,
          input.html,
          input.cc ?? null,
          input.bcc ?? null,
          input.replyTo ?? null,
          JSON.stringify(store(input.attachments)),
          at,
          input.links?.username ?? null,
          input.links?.paymentId ?? null,
          input.links?.templateId ?? null,
          input.sentBy ?? null,
        ],
      );
      return { status: "scheduled", scheduled: toScheduled(r) };
    }
    const { logId: _, ...sent } = await this.deliver(input, pinned);
    return sent;
  }

  /** Sends now and writes the log row (sent or failed). Throws again on failure. */
  private async deliver(
    input: RouteInput,
    pinned: string | null,
    extra: { scheduledEmailId?: string; resentFromLogId?: string } = {},
  ): Promise<Extract<RouteResult, { status: "sent" }> & { logId: string }> {
    try {
      const sent = await this.sendEmail(input, pinned);
      const logId = await this.log(input, "sent", sent.account, { messageId: sent.messageId, ...extra });
      return { status: "sent", success: true, ...sent, logId };
    } catch (e) {
      const err = e as Error & { account?: { id: string | null; label: string; fromEmail: string } };
      const logId = await this.log(input, "failed", err.account ?? null, { error: err.message, ...extra });
      throw Object.assign(err, { logId });
    }
  }

  private async log(
    m: RouteInput,
    status: "sent" | "failed",
    account: { id: string | null; label: string; fromEmail: string } | null,
    x: { messageId?: string; error?: string; scheduledEmailId?: string; resentFromLogId?: string },
  ): Promise<string> {
    const size = (m.attachments ?? []).reduce((n, a) => n + a.content.length, 0);
    // Never a login code: whoever can see the logs could use it.
    const keep = status === "failed" && size <= MAX_RESEND_ATTACHMENTS && m.sentBy !== "verification code";
    const [r] = await this.db.query(
      `insert into mail_logs (event_type, mail_account_id, mail_account_label, mail_account_from_email, to_email, subject, status, message_id,
         error, scheduled_email_id, sent_by, username, payment_id, template_id, resend_payload, has_resend_payload, resent_from_log_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) returning id`,
      [
        m.eventType,
        account?.id ?? null,
        account?.label ?? null,
        account?.fromEmail ?? null,
        m.to,
        m.subject,
        status,
        x.messageId ?? null,
        x.error?.slice(0, 1000) ?? null,
        x.scheduledEmailId ?? null,
        m.sentBy ?? null,
        m.links?.username ?? null,
        m.links?.paymentId ?? null,
        m.links?.templateId ?? null,
        keep ? JSON.stringify({ html: m.html, cc: m.cc ?? null, bcc: m.bcc ?? null, replyTo: m.replyTo ?? null, attachments: store(m.attachments) }) : null,
        keep,
        x.resentFromLogId ?? null,
      ],
    );
    return r.id;
  }

  // ---------- The queue ----------

  /**
   * Sends the scheduled emails that are due (up to 100, oldest first). Each row is claimed first (pending →
   * sending, one atomic update), so two servers never send the same email. One failure doesn't stop the rest.
   */
  async processDue(): Promise<{ sent: number; failed: number }> {
    // Rows left in "sending" by a server that stopped mid-send are tried again.
    await this.db.query("update mail_scheduled set status = 'pending' where status = 'sending' and send_at < now() - interval '15 minutes'");
    const due = await this.db.query(
      `update mail_scheduled set status = 'sending'
       where id in (select id from mail_scheduled where status = 'pending' and send_at <= now() order by send_at limit 100 for update skip locked)
       returning *`,
    );
    let sent = 0;
    let failed = 0;
    for (const r of due.sort((a, b) => +a.send_at - +b.send_at)) {
      const input: RouteInput = {
        eventType: r.event_type,
        to: r.to_email,
        subject: r.subject,
        html: r.html,
        cc: r.cc,
        bcc: r.bcc,
        replyTo: r.reply_to,
        attachments: restore(r.attachments),
        links: { username: r.username, paymentId: r.payment_id, templateId: r.template_id },
        sentBy: r.sent_by,
      };
      try {
        await this.deliver(input, r.mail_account_id, { scheduledEmailId: r.id });
        await this.db.query("update mail_scheduled set status = 'sent', sent_at = now(), error = null where id = $1", [r.id]);
        sent++;
      } catch (e) {
        await this.db.query("update mail_scheduled set status = 'failed', error = $2 where id = $1", [r.id, (e as Error).message.slice(0, 1000)]);
        console.warn(`Scheduled email ${r.id} to ${r.to_email}: ${(e as Error).message}`);
        failed++;
      }
    }
    return { sent, failed };
  }

  /** Emails waiting to go; with username, only those to that user. */
  async scheduled(limit = 200, username?: string): Promise<Scheduled[]> {
    const rows = await this.db.query(
      "select * from mail_scheduled where status in ('pending', 'sending') and ($2::text is null or username = $2) order by send_at limit $1",
      [limit, username ?? null],
    );
    return rows.map(toScheduled);
  }

  /** Stops a scheduled email that hasn't gone yet. */
  async cancelScheduled(id: string, username?: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    return (
      await this.db.query("delete from mail_scheduled where id = $1 and status = 'pending' and ($2::text is null or username = $2) returning id", [
        id,
        username ?? null,
      ])
    ).length > 0;
  }

  // ---------- Logs ----------

  private logWhere(f: LogFilter): { sql: string; params: unknown[] } {
    const params: unknown[] = [];
    const where: string[] = [];
    /** Every ? in sql becomes this value's $n. */
    const add = (sql: string, v: unknown) => {
      params.push(v);
      const n = `$${params.length}`;
      where.push(sql.replace(/\?/g, () => n));
    };
    if (f.username) add("username = ?", f.username);
    if (f.status) add("status = ?", f.status);
    if (f.eventType) add("event_type = ?", f.eventType);
    // % and _ typed in the search are matched as themselves.
    if (f.q?.trim()) add("(to_email ilike ? or subject ilike ? or username ilike ?)", `%${f.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    if (f.from) add("sent_at >= ?", f.from);
    if (f.to) add("sent_at < ?", f.to);
    return { sql: where.length ? `where ${where.join(" and ")}` : "", params };
  }

  async logs(f: LogFilter): Promise<{ logs: MailLog[]; total: number; counts: { sent: number; failed: number } }> {
    const { sql, params } = this.logWhere(f);
    const limit = Math.min(Math.max(f.limit ?? 50, 1), 200);
    const rows = await this.db.query(`select ${LOG_COLS} from mail_logs ${sql} order by sent_at desc limit ${limit} offset ${Math.max(0, f.offset ?? 0)}`, params);
    const { sql: sql2, params: p2 } = this.logWhere({ ...f, status: undefined });
    const [c] = await this.db.query(
      `select count(*) filter (where status = 'sent')::int as sent, count(*) filter (where status = 'failed')::int as failed from mail_logs ${sql2}`,
      p2,
    );
    return { logs: rows.map(toLog), total: f.status ? c[f.status] : c.sent + c.failed, counts: { sent: c.sent, failed: c.failed } };
  }

  /** Every matching row (up to 50,000), for the CSV export. */
  async allLogs(f: LogFilter): Promise<MailLog[]> {
    const { sql, params } = this.logWhere(f);
    return (await this.db.query(`select ${LOG_COLS} from mail_logs ${sql} order by sent_at desc limit 50000`, params)).map(toLog);
  }

  /** Who a logged email went to (its username), or undefined if there's no such email. */
  async logOwner(id: string): Promise<{ username: string | null } | undefined> {
    if (!isUuid(id)) return undefined;
    const [r] = await this.db.query("select username from mail_logs where id = $1", [id]);
    return r ? { username: r.username ?? null } : undefined;
  }

  /** A failed email as it would be sent again: the row and its full HTML (in the layout). */
  async resendPreview(id: string): Promise<{ log: MailLog; html: string | null; cc: string | null; bcc: string | null; attachments: string[] } | undefined> {
    if (!isUuid(id)) return undefined;
    const [r] = await this.db.query(`select ${LOG_COLS}, resend_payload from mail_logs where id = $1`, [id]);
    if (!r) return undefined;
    const p = r.resend_payload as { html: string; cc: string | null; bcc: string | null; attachments: StoredAttachment[] } | null;
    return {
      log: toLog(r),
      html: p ? wrapLayout(p.html) : null,
      cc: p?.cc ?? null,
      bcc: p?.bcc ?? null,
      attachments: (p?.attachments ?? []).map((a) => a.filename),
    };
  }

  /** Sends a failed email again, now: a new log row, linked both ways with the old one. */
  async resend(id: string, by: string): Promise<MailLog> {
    if (!isUuid(id)) throw new MailError(404, "No such email.");
    const [r] = await this.db.query("select * from mail_logs where id = $1", [id]);
    if (!r) throw new MailError(404, "No such email.");
    if (r.status !== "failed") throw new MailError(409, "Only failed emails can be sent again.");
    if (r.resent_log_id) throw new MailError(409, "This email was already sent again.");
    if (!r.resend_payload) throw new MailError(409, "This email can't be sent again: its content wasn't kept (its files were too big).");
    const p = r.resend_payload as { html: string; cc: string | null; bcc: string | null; replyTo: string | null; attachments: StoredAttachment[] };
    const input: RouteInput = {
      eventType: r.event_type,
      to: r.to_email,
      subject: r.subject,
      html: p.html,
      cc: p.cc,
      bcc: p.bcc,
      replyTo: p.replyTo,
      attachments: restore(p.attachments),
      links: { username: r.username, paymentId: r.payment_id, templateId: r.template_id },
      sentBy: by,
    };
    const rule = await this.activeRule(r.event_type);
    let newId: string;
    try {
      newId = (await this.deliver(input, rule?.mail_account_id ?? null, { resentFromLogId: id })).logId;
    } catch (e) {
      newId = (e as { logId?: string }).logId ?? "";
      if (newId) await this.db.query("update mail_logs set resent_log_id = $2, resent_at = now() where id = $1", [id, newId]);
      throw new MailError(502, `It failed again: ${(e as Error).message}`);
    }
    await this.db.query("update mail_logs set resent_log_id = $2, resent_at = now() where id = $1", [id, newId]);
    const [n] = await this.db.query(`select ${LOG_COLS} from mail_logs where id = $1`, [newId]);
    return toLog(n);
  }

  // ---------- Once-only automatic emails ----------

  /** Records that an automatic email for this key was sent; false if it already was. */
  async claimTrigger(key: string): Promise<boolean> {
    return (await this.db.query("insert into mail_triggers (key) values ($1) on conflict do nothing returning key", [key])).length > 0;
  }

  async releaseTrigger(key: string) {
    await this.db.query("delete from mail_triggers where key = $1", [key]);
  }
}

function toScheduled(r: Record<string, any>): Scheduled {
  return {
    id: r.id,
    eventType: r.event_type,
    to: r.to_email,
    subject: r.subject,
    sendAt: iso(r.send_at),
    status: r.status,
    error: r.error ?? null,
    mailAccountId: r.mail_account_id ?? null,
    username: r.username ?? null,
    created: iso(r.created),
  };
}

// ---------- Worker ----------

const worker = globalThis as { __nokardMailWorker?: ReturnType<typeof setInterval> };

/**
 * Every minute: sends the scheduled emails that are due, then runs `extra` (the automatic emails that come from a
 * date, like "plan ending soon"). Started once per server (instrumentation.ts, or the first request).
 */
export function ensureMailWorker(mail: MailService, beforeRun: () => Promise<void>, extra: () => Promise<void>) {
  if (worker.__nokardMailWorker) return;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await beforeRun();
      const { sent, failed } = await mail.processDue();
      if (sent || failed) console.log(`Scheduled emails: ${sent} sent, ${failed} failed`);
      await extra();
    } catch (e) {
      console.warn(`Mail worker: ${(e as Error).message}`);
    } finally {
      running = false;
    }
  };
  worker.__nokardMailWorker = setInterval(run, 60_000);
  worker.__nokardMailWorker.unref?.();
  setTimeout(run, 5_000).unref?.();
}
