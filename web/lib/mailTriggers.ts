/**
 * Automatic system email: when something happens (sign-up, payment, plan ending…), the newest published template
 * of that category is filled in for the user and sent through routeAndSend. No published template: nothing is sent.
 * The admin's "Send" on a template uses the same sendTemplate, for the users they pick.
 *
 * fire() never throws and never slows the request down: a failed email is in the logs, where it can be sent again.
 */
import { BillingStore, formatRupees } from "./billing";
import { config } from "./config";
import type { Db } from "./db";
import { invoicePdf } from "./invoicePdf";
import type { Attachment } from "./mailProvider";
import type { Category, Values } from "./mailShared";
import type { MailService, RouteResult } from "./mailSend";
import { type MailTemplate, type MailTemplateStore, renderFor } from "./mailTemplates";
import type { UserRecord, UserStore } from "./users";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TZ = "Asia/Kolkata";

/** This server's public address, for links and pictures in emails (PUBLIC_URL, else the last one requests came to). */
const origin = globalThis as { __nokardOrigin?: string };
export function rememberOrigin(o: string) {
  if (o && !o.includes("localhost") && !o.includes("127.0.0.1")) origin.__nokardOrigin = o;
  else origin.__nokardOrigin ??= o;
}
export const mailOrigin = () => config.publicUrl || origin.__nokardOrigin || `http://localhost:${config.port}`;

const day = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: TZ }) : "";

type Recipient = Pick<UserRecord, "username" | "name" | "email" | "phone">;

export type SendOpts = {
  /** Values only this email has (new_password, amount…). */
  extra?: Values;
  paymentId?: string | null;
  referenceDate?: Date | string | null;
  cc?: string | null;
  bcc?: string | null;
  sentBy?: string | null;
};

export class MailTriggers {
  constructor(
    private readonly db: Db,
    private readonly mail: MailService,
    private readonly templates: MailTemplateStore,
    private readonly users: UserStore,
    private readonly billing: BillingStore,
  ) {}

  /** The values every email can use, for this user. */
  async values(u: Recipient): Promise<Values> {
    const name = (u.name ?? "").trim() || u.username;
    const [status, seller] = await Promise.all([this.billing.status(u.username).catch(() => null), this.billing.invoiceSettings().catch(() => null)]);
    const base = mailOrigin();
    return {
      name,
      first_name: name.split(/\s+/)[0],
      username: u.username,
      email: u.email ?? "",
      phone: u.phone ?? "",
      app_name: "NoKard",
      app_link: config.appDownloadUrl || `${base}/app.apk`,
      plan_name: status?.planName ?? "",
      plan_expires: day(status?.expiresAt),
      scans_left: status?.scansLeft == null ? "" : String(status.scansLeft),
      free_scans: status ? String(status.freeScans) : "",
      support_email: seller?.email ?? "",
      today: day(new Date()),
    };
  }

  /** The files that go with this template's email: its fixed files, plus the GST invoice when asked for. */
  private async attachments(t: MailTemplate, paymentId?: string | null): Promise<Attachment[]> {
    const files: Attachment[] = t.files.length ? await this.templates.fileData(t.id) : [];
    if (t.attachInvoice && paymentId) {
      const inv = await this.billing.invoice(paymentId).catch(() => undefined);
      if (inv?.details && inv.payment.invoiceNo) {
        const pdf = await invoicePdf(inv.payment, inv.details);
        files.push({ filename: `Invoice-${inv.payment.invoiceNo.replace(/\//g, "-")}.pdf`, content: Buffer.from(pdf), contentType: "application/pdf" });
      }
    }
    return files;
  }

  /** Fills in the template for the user and sends it (routeAndSend). Null: the user has no valid email address. */
  async sendTemplate(t: MailTemplate, u: Recipient, o: SendOpts = {}): Promise<RouteResult | null> {
    const to = (u.email ?? "").trim();
    if (!EMAIL.test(to)) return null;
    const values = { ...(await this.values(u)), ...(o.extra ?? {}) };
    const { subject, html } = renderFor(t, values, mailOrigin());
    return this.mail.routeAndSend({
      eventType: t.category,
      to,
      subject,
      html,
      cc: o.cc === undefined ? t.defaultCc : o.cc,
      bcc: o.bcc === undefined ? t.defaultBcc : o.bcc,
      replyTo: t.replyTo,
      attachments: await this.attachments(t, o.paymentId),
      context: { referenceDate: o.referenceDate ?? null },
      links: { username: u.username, paymentId: o.paymentId ?? null, templateId: t.id },
      sentBy: o.sentBy ?? null,
    });
  }

  /** Something happened: sends the category's published template to the user, if there is one. */
  async notify(category: Category, username: string, o: SendOpts = {}): Promise<RouteResult | null> {
    const t = await this.templates.publishedFor(category);
    if (!t) return null;
    const u = await this.users.find(username);
    if (!u) return null;
    return this.sendTemplate(t, u, o);
  }

  /** notify, in the background: never throws, never delays the caller. */
  fire(category: Category, username: string, o: SendOpts = {}) {
    void this.notify(category, username, o).then(
      (r) => r && console.log(`email ${category} to ${username}: ${r.status}`),
      (e) => console.warn(`email ${category} to ${username} failed: ${(e as Error).message}`),
    );
  }

  /** A paid plan: "Plan bought", with the amount and invoice number (and the invoice PDF if the template asks). */
  async planPurchased(paymentId: string) {
    const p = await this.billing.payment(paymentId);
    if (!p) return;
    const status = await this.billing.status(p.username).catch(() => null);
    this.fire("plan_purchased", p.username, {
      paymentId,
      referenceDate: status?.expiresAt ?? null,
      extra: { plan_name: p.planName, amount: formatRupees(p.total), invoice_no: p.invoiceNo ?? "" },
    });
  }

  // ---------- Emails that come from a date ----------

  private lastDateCheck = 0;

  /**
   * "Plan ending soon" (7 days before the end, once per plan) and "Plan ended" (within 3 days after, once per plan).
   * Runs from the mail worker, at most every 10 minutes; only for categories with a published template.
   */
  async checkDates(now = Date.now()) {
    if (now - this.lastDateCheck < 10 * 60_000) return;
    this.lastDateCheck = now;
    const [expiring, expired] = await Promise.all([this.templates.publishedFor("plan_expiring"), this.templates.publishedFor("plan_expired")]);
    if (expiring) {
      const rows = await this.db.query(
        `select a.username, a.expires_at from accounts a join users u on u.username = a.username
         where u.removed_at is null and not a.unlimited and a.plan_id is not null and a.expires_at > now() and a.expires_at <= now() + interval '7 days'`,
      );
      for (const r of rows) await this.once(`plan_expiring:${r.username}:${new Date(r.expires_at).toISOString()}`, expiring, r.username, r.expires_at);
    }
    if (expired) {
      const rows = await this.db.query(
        `select a.username, a.expires_at from accounts a join users u on u.username = a.username
         where u.removed_at is null and not a.unlimited and a.plan_id is not null and a.expires_at <= now() and a.expires_at > now() - interval '3 days'`,
      );
      for (const r of rows) await this.once(`plan_expired:${r.username}:${new Date(r.expires_at).toISOString()}`, expired, r.username, r.expires_at);
    }
  }

  private async once(key: string, t: MailTemplate, username: string, referenceDate: Date) {
    if (!(await this.mail.claimTrigger(key))) return;
    try {
      const u = await this.users.find(username);
      if (u) await this.sendTemplate(t, u, { referenceDate, extra: { plan_expires: day(referenceDate) } });
    } catch (e) {
      // It's in the logs (failed), where the admin can send it again; it isn't tried again on its own.
      console.warn(`email ${t.category} to ${username} failed: ${(e as Error).message}`);
    }
  }
}
