/**
 * Razorpay Payment Links: the server creates a link for the plan's price + GST, the app opens it in the browser
 * (UPI, cards, net banking, wallets), and Razorpay sends the buyer back to /billing/return.
 * The plan starts when the return is verified (signature), or when the app next asks and the link shows as paid.
 *
 * Needs RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET (Razorpay Dashboard > Account & Settings > API Keys).
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export type LinkRequest = {
  /** Our payment id; Razorpay sends it back as razorpay_payment_link_reference_id. */
  referenceId: string;
  /** Paise. */
  amount: number;
  description: string;
  customer: { name?: string; email?: string; contact?: string };
  callbackUrl: string;
  expiresAt: Date;
};
export type LinkState = { status: "created" | "partially_paid" | "paid" | "expired" | "cancelled"; amountPaid: number; paymentId?: string };

export type PaymentProvider = {
  configured: () => boolean;
  /** The key ID in use (which Razorpay account makes the links). */
  keyId: string;
  createLink: (req: LinkRequest) => Promise<{ id: string; url: string }>;
  fetchLink: (id: string) => Promise<LinkState>;
  fetchPayment: (id: string) => Promise<{ method?: string; refunded: boolean }>;
  /** Tries the keys with a harmless read (lists one payment): "ok", or Razorpay's reason. */
  check: () => Promise<{ ok: boolean; message: string }>;
  /** Checks the signature on the redirect back from Razorpay. */
  verifyReturn: (q: { linkId: string; referenceId: string; status: string; paymentId: string; signature: string }) => boolean;
};

const API = "https://api.razorpay.com/v1";

export function razorpay(keyId: string, keySecret: string): PaymentProvider {
  const auth = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;

  async function call(method: string, path: string, body?: unknown) {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, {
        method,
        headers: { Authorization: auth, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      throw new Error(`Couldn't reach Razorpay: ${(e as Error).message}`);
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (!res.ok) throw new Error(`Razorpay: ${data.error?.description ?? `error ${res.status}`}`);
    return data;
  }

  return {
    configured: () => !!(keyId && keySecret),
    keyId,

    async createLink(r) {
      const d = await call("POST", "/payment_links", {
        amount: r.amount,
        currency: "INR",
        accept_partial: false,
        description: r.description.slice(0, 2048),
        reference_id: r.referenceId,
        customer: Object.fromEntries(Object.entries(r.customer).filter(([, v]) => v)),
        notify: { sms: false, email: false },
        reminder_enable: false,
        callback_url: r.callbackUrl,
        callback_method: "get",
        expire_by: Math.floor(r.expiresAt.getTime() / 1000),
      });
      return { id: d.id as string, url: d.short_url as string };
    },

    async fetchLink(id) {
      const d = await call("GET", `/payment_links/${encodeURIComponent(id)}`);
      const paid = (d.payments as { payment_id: string; status: string }[] | null)?.find((p) => p.status === "captured");
      return { status: d.status, amountPaid: Number(d.amount_paid ?? 0), paymentId: paid?.payment_id };
    },

    async fetchPayment(id) {
      const d = await call("GET", `/payments/${encodeURIComponent(id)}`);
      return { method: d.method as string | undefined, refunded: Number(d.amount_refunded ?? 0) > 0 };
    },

    async check() {
      if (!keyId || !keySecret) return { ok: false, message: "Add the key ID and key secret first." };
      try {
        await call("GET", "/payments?count=1");
        return { ok: true, message: `Connected (${keyId.startsWith("rzp_live_") ? "live" : "test"} mode).` };
      } catch (e) {
        const m = (e as Error).message.replace(/^Razorpay: /, "");
        if (/authentication failed/i.test(m)) return { ok: false, message: "Razorpay says the key ID or secret is wrong (Authentication failed)." };
        if (/access denied/i.test(m))
          return {
            ok: false,
            message:
              "Razorpay accepted the keys but refused access (Access Denied). Check IP whitelisting and that API access is enabled for this account in the Razorpay Dashboard.",
          };
        return { ok: false, message: m };
      }
    },

    verifyReturn({ linkId, referenceId, status, paymentId, signature }) {
      if (!keySecret) return false;
      const expected = createHmac("sha256", keySecret).update(`${linkId}|${referenceId}|${status}|${paymentId}`).digest("hex");
      const a = Buffer.from(expected);
      const b = Buffer.from(signature);
      return a.length === b.length && timingSafeEqual(a, b);
    },
  };
}
