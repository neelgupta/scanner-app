/**
 * Low-credit alerts. OpenAI, Gemini and Azure give no way to read the remaining balance with a normal API key, so the
 * admin enters the credit they loaded (Settings → Low-credit alerts) and the balance is estimated as that minus the
 * cost of the AI calls logged since (ai_usage, see lib/aiUsage.ts). When it falls to the limit ($5 by default) one
 * email and one WhatsApp message go to that account's contact. Entering a new credit starts over and re-arms the alert.
 *
 * It's an estimate (list prices; a model with no price counts as free), so the admin corrects it by entering the real
 * balance when they top up. The WhatsApp message uses an approved template (config.whatsapp), the only kind WhatsApp
 * lets a business send first.
 */
import { config } from "./config";
import type { Db } from "./db";
import type { MailService } from "./mailSend";

export const CREDIT_PROVIDERS = ["openai", "gemini", "azure"] as const;
export type CreditProvider = (typeof CREDIT_PROVIDERS)[number];

export const PROVIDER_LABEL: Record<CreditProvider, string> = { openai: "OpenAI", gemini: "Google Gemini", azure: "Azure Document Intelligence" };
/** The name each service has in the ai_usage table. */
const USAGE_PROVIDER: Record<CreditProvider, string> = { openai: "openai", gemini: "gemini", azure: "azure-ocr" };

export const DEFAULT_LIMIT_USD = 5;

type Entry = {
  /** The credit (USD) the admin said the account had when `since`. */
  creditUsd: number;
  since: string;
  limitUsd: number;
  email: string;
  whatsapp: string;
  alertedAt: string | null;
};
type Stored = Partial<Record<CreditProvider, Entry>>;

export type CreditView = Entry & { provider: CreditProvider; label: string; spentUsd: number; balanceUsd: number; low: boolean };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Digits with the country code, as WhatsApp wants. A 10-digit number is taken as Indian. null if it isn't a number. */
export function whatsappNumber(raw: string): string | null {
  const d = raw.replace(/\D/g, "").replace(/^00/, "");
  if (d.length === 10) return `91${d}`;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

export class CreditAlertError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export class CreditAlertStore {
  constructor(
    private readonly db: Db,
    private readonly mail: MailService,
  ) {}

  private async read(): Promise<Stored> {
    const [r] = await this.db.query("select value from settings where key = 'credit_alerts'");
    return (r?.value as Stored) ?? {};
  }

  private async write(s: Stored) {
    await this.db.query(
      "insert into settings (key, value) values ('credit_alerts', $1::jsonb) on conflict (key) do update set value = excluded.value",
      [JSON.stringify(s)],
    );
  }

  private async spent(p: CreditProvider, since: string): Promise<number> {
    const [r] = await this.db.query("select coalesce(sum(cost_usd), 0)::float as c from ai_usage where provider = $1 and at >= $2", [USAGE_PROVIDER[p], since]);
    return r.c as number;
  }

  private async viewOf(p: CreditProvider, e: Entry): Promise<CreditView> {
    const spentUsd = await this.spent(p, e.since);
    const balanceUsd = e.creditUsd - spentUsd;
    return { ...e, provider: p, label: PROVIDER_LABEL[p], spentUsd, balanceUsd, low: balanceUsd <= e.limitUsd };
  }

  /** What each provider is set to, with the estimated balance. */
  async list(): Promise<CreditView[]> {
    const s = await this.read();
    return Promise.all(CREDIT_PROVIDERS.filter((p) => s[p]).map((p) => this.viewOf(p, s[p]!)));
  }

  /**
   * Saves one provider's settings. A new `creditUsd` (the balance right now) restarts the count from now and re-arms
   * the alert; without it the credit, the count and the alert state stay.
   */
  async save(p: CreditProvider, input: { creditUsd?: number; limitUsd: number; email: string; whatsapp: string }): Promise<void> {
    const email = input.email.trim();
    const whatsapp = input.whatsapp.trim();
    if (email && !EMAIL.test(email)) throw new CreditAlertError(400, "That email address doesn't look right.");
    if (whatsapp && !whatsappNumber(whatsapp)) throw new CreditAlertError(400, "The WhatsApp number needs the country code, like +91 98765 43210.");
    if (!Number.isFinite(input.limitUsd) || input.limitUsd < 0 || input.limitUsd > 100000) throw new CreditAlertError(400, "The alert limit is an amount in dollars.");
    const s = await this.read();
    const old = s[p];
    if (input.creditUsd === undefined && !old) throw new CreditAlertError(400, "Enter the balance this account has now.");
    if (input.creditUsd !== undefined && (!Number.isFinite(input.creditUsd) || input.creditUsd < 0 || input.creditUsd > 1e7))
      throw new CreditAlertError(400, "The balance is an amount in dollars.");
    const restart = input.creditUsd !== undefined;
    s[p] = {
      creditUsd: restart ? input.creditUsd! : old!.creditUsd,
      since: restart ? new Date().toISOString() : old!.since,
      limitUsd: input.limitUsd,
      email,
      whatsapp,
      alertedAt: restart ? null : old!.alertedAt,
    };
    await this.write(s);
  }

  async remove(p: CreditProvider): Promise<void> {
    const s = await this.read();
    delete s[p];
    await this.write(s);
  }

  /** Every minute (from the mail worker): alerts for each provider that has fallen to its limit and wasn't alerted yet. */
  async check(): Promise<void> {
    const s = await this.read();
    for (const p of CREDIT_PROVIDERS) {
      const e = s[p];
      if (!e || (!e.email && !e.whatsapp) || e.alertedAt) continue;
      const v = await this.viewOf(p, e);
      if (!v.low) continue;
      // One server sends it, once per top-up (a new credit changes `since`).
      const key = `credit-low:${p}:${e.since}`;
      if (!(await this.mail.claimTrigger(key))) continue;
      const results = await this.notify(v, false);
      if (results.some((r) => r.ok)) {
        const fresh = await this.read();
        if (fresh[p]?.since === e.since) await this.write({ ...fresh, [p]: { ...fresh[p]!, alertedAt: new Date().toISOString() } });
      } else {
        await this.mail.releaseTrigger(key); // nothing got through: try again next minute
      }
    }
  }

  /** Sends the alert for one provider right now (the Test button), whatever its balance. */
  async test(p: CreditProvider): Promise<{ channel: string; ok: boolean; message: string }[]> {
    const e = (await this.read())[p];
    if (!e) throw new CreditAlertError(400, "Save this provider's settings first.");
    if (!e.email && !e.whatsapp) throw new CreditAlertError(400, "Add an email address or a WhatsApp number first.");
    return this.notify(await this.viewOf(p, e), true);
  }

  private async notify(v: CreditView, test: boolean) {
    const money = (n: number) => `$${n.toFixed(2)}`;
    const out: { channel: string; ok: boolean; message: string }[] = [];
    if (v.email) {
      const subject = `${test ? "[Test] " : ""}${v.label} credit is low: about ${money(v.balanceUsd)} left`;
      const html = `<p>The ${v.label} account used by the card scanner is running low on credit.</p>
<p><strong>Estimated balance: ${money(v.balanceUsd)}</strong> (alert limit ${money(v.limitUsd)}).</p>
<p>Please add credit so card scanning keeps working.${test ? " This is a test message." : ""}</p>`;
      try {
        await this.mail.routeAndSend({ eventType: "general", to: v.email, subject, html, sentBy: "credit alert" });
        out.push({ channel: "Email", ok: true, message: `Sent to ${v.email}.` });
      } catch (e) {
        console.warn(`Credit alert email to ${v.email} failed: ${(e as Error).message}`);
        out.push({ channel: "Email", ok: false, message: (e as Error).message });
      }
    }
    if (v.whatsapp) {
      try {
        await sendWhatsApp(v.whatsapp, [v.label, money(v.balanceUsd), money(v.limitUsd)]);
        out.push({ channel: "WhatsApp", ok: true, message: `Sent to ${v.whatsapp}.` });
      } catch (e) {
        console.warn(`Credit alert WhatsApp to ${v.whatsapp} failed: ${(e as Error).message}`);
        out.push({ channel: "WhatsApp", ok: false, message: (e as Error).message });
      }
    }
    return out;
  }
}

/**
 * Sends the approved template (config.whatsapp.template, English) through the WhatsApp Cloud API. Its body has three
 * variables: {{1}} the service, {{2}} the estimated balance, {{3}} the alert limit.
 */
async function sendWhatsApp(to: string, params: string[]): Promise<void> {
  const { token, phoneId, template } = config.whatsapp;
  if (!token || !phoneId) throw new Error("WhatsApp isn't set up (Settings → API keys → WhatsApp).");
  const number = whatsappNumber(to);
  if (!number) throw new Error("Invalid WhatsApp number.");
  let res: Response;
  try {
    res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: number,
        type: "template",
        template: { name: template, language: { code: "en" }, components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }] },
      }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new Error(`Couldn't reach WhatsApp: ${(e as Error).message}`);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(`WhatsApp: ${body.error?.message ?? res.status}`);
  }
}
