/**
 * System email: the only code that talks to a mail library. Chosen by EMAIL_PROVIDER (config.emailProvider), so
 * adding SendGrid or SES later is one new class and one more case in mailProvider().
 */
import nodemailer from "nodemailer";
import { config } from "./config";

/** A mailbox to send from, with its secrets already decrypted. */
export type SenderAccount =
  | { kind: "smtp"; fromName: string | null; fromEmail: string; host: string; port: number; user: string | null; pass: string | null }
  | { kind: "oauth_google"; fromName: string | null; fromEmail: string; refreshToken: string };

export type Attachment = { filename: string; content: Buffer; contentType: string };

export type OutgoingMail = {
  to: string;
  cc?: string | null;
  bcc?: string | null;
  replyTo?: string | null;
  subject: string;
  html: string;
  text: string;
  attachments?: Attachment[];
};

export interface MailProvider {
  send(account: SenderAccount, mail: OutgoingMail): Promise<{ messageId: string }>;
  /** Checks the login without sending anything. */
  verify(account: SenderAccount): Promise<void>;
}

/** "Name" <email>, quoted safely. */
export function fromHeader(name: string | null, email: string) {
  const n = (name ?? "").replace(/["\\\r\n<>]/g, "").trim();
  return n ? { name: n, address: email } : email;
}

class NodemailerProvider implements MailProvider {
  private transport(a: SenderAccount) {
    if (a.kind === "oauth_google") {
      if (!config.google.webClientId || !config.google.clientSecret)
        throw new Error("The Google web client isn't set up (admin panel → Settings → API keys → Google).");
      return nodemailer.createTransport({
        service: "gmail",
        auth: {
          type: "OAuth2",
          user: a.fromEmail,
          clientId: config.google.webClientId,
          clientSecret: config.google.clientSecret,
          refreshToken: a.refreshToken,
        },
      });
    }
    // Without a host nodemailer quietly tries localhost:587 and fails with ECONNREFUSED: say what's wrong instead.
    if (!a.host) throw new Error("This mailbox has no SMTP server. Edit it and enter the host.");
    return nodemailer.createTransport({
      host: a.host,
      port: a.port,
      secure: a.port === 465,
      auth: a.user ? { user: a.user, pass: a.pass ?? "" } : undefined,
      connectionTimeout: 20_000,
      greetingTimeout: 15_000,
      socketTimeout: 60_000,
    });
  }

  async send(a: SenderAccount, m: OutgoingMail) {
    const t = this.transport(a);
    try {
      const info = await t.sendMail({
        from: fromHeader(a.fromName, a.fromEmail),
        to: m.to,
        cc: m.cc || undefined,
        bcc: m.bcc || undefined,
        replyTo: m.replyTo || undefined,
        subject: m.subject,
        html: m.html,
        text: m.text,
        attachments: m.attachments?.map((x) => ({ filename: x.filename, content: x.content, contentType: x.contentType })),
      });
      return { messageId: String(info.messageId ?? "") };
    } catch (e) {
      throw new Error(readable(e));
    } finally {
      t.close();
    }
  }

  async verify(a: SenderAccount) {
    const t = this.transport(a);
    try {
      await t.verify();
    } catch (e) {
      throw new Error(readable(e));
    } finally {
      t.close();
    }
  }
}

/** Mail library errors in words an admin can act on. */
function readable(e: unknown): string {
  const err = e as { code?: string; responseCode?: number; message?: string };
  const msg = err.message ?? String(e);
  if (err.code === "EAUTH" || err.responseCode === 535)
    return /invalid_grant/i.test(msg)
      ? "Google no longer allows this mailbox (access removed or expired). Reconnect this mailbox."
      : `The mail server refused the login. Check the username and password (Gmail and Outlook need an app password). ${msg}`;
  if (/invalid_grant/i.test(msg)) return "Google no longer allows this mailbox (access removed or expired). Reconnect this mailbox.";
  if (err.code === "ECONNREFUSED") return `The mail server refused the connection. Check the host and port. (${msg})`;
  if (err.code === "ETIMEDOUT" || err.code === "ESOCKET" || err.code === "ECONNECTION")
    return `Couldn't reach the mail server. Check the host and port (587 or 465). (${msg})`;
  if (err.code === "EDNS" || err.code === "ENOTFOUND") return `No mail server at that host name. (${msg})`;
  return msg;
}

let cached: MailProvider | null = null;

export function mailProvider(): MailProvider {
  if (cached) return cached;
  switch (config.emailProvider) {
    case "nodemailer":
      return (cached = new NodemailerProvider());
    default:
      throw new Error(`EMAIL_PROVIDER "${config.emailProvider}" isn't supported. Use "nodemailer".`);
  }
}
