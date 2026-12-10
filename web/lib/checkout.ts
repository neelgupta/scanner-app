/** Shared by the billing routes: how a plan is shown to buyers, and confirming payments with Razorpay. */
import { BillingError, type Payment, type Plan, priceWithGst } from "./billing";
import { HttpError, deps } from "./http";

/** A plan as the app shows it: prices in paise with the GST worked out. */
export function planView(p: Plan) {
  const { gst, total } = priceWithGst(p.price, p.gstPercent);
  return {
    id: p.id,
    name: p.name,
    description: p.description ?? null,
    price: p.price,
    gstPercent: p.gstPercent,
    gst,
    total,
    durationDays: p.durationDays,
    scanLimit: p.scanLimit,
    features: p.features,
  };
}

/** How long a payment link stays open (Razorpay needs at least 15 minutes). */
export const LINK_MINUTES = 60;

/**
 * Asks Razorpay whether a pending payment went through, and starts the plan if it did.
 * Covers buyers who paid but never came back through the return page. Problems reaching Razorpay are ignored
 * (it's checked again next time).
 */
export async function syncPayment(p: Payment, now = new Date()): Promise<void> {
  if (p.status !== "created" || !p.linkId || !deps.payments.configured()) return;
  // A link made with another Razorpay key can't be checked with this one.
  if (p.providerKey && p.providerKey !== deps.payments.keyId) return;
  try {
    const link = await deps.payments.fetchLink(p.linkId);
    if (link.status === "paid" && link.amountPaid >= p.total) {
      if (await deps.billing.markPaid(p.id, link.paymentId, now)) {
        console.log(`payment ${p.id}: ${p.username} bought ${p.planName}`);
        void deps.mailTriggers.planPurchased(p.id).catch(() => {});
      }
    } else if (link.status === "expired" || link.status === "cancelled") {
      await deps.billing.updatePayment(p.id, { status: "expired" });
    }
  } catch (e) {
    console.warn(`Couldn't check payment ${p.id}: ${(e as Error).message}`);
  }
}

/** Checks the user's latest payments still waiting with Razorpay (a plan just bought in the browser starts). */
export async function syncPending(userId: string) {
  for (const p of (await pendingPayments(userId)).slice(0, 3)) await syncPayment(p);
}

/** The user's payments still waiting (most recent first). */
export async function pendingPayments(userId: string): Promise<Payment[]> {
  return (await deps.billing.payments(userId)).filter((p) => p.status === "created").sort((a, b) => b.created.localeCompare(a.created));
}

/** Takes a scan from the allowance, or answers 402 Payment Required (the app then shows the plans). */
export async function chargeScan(username: string): Promise<"free" | "plan"> {
  try {
    return await deps.billing.useScan(username);
  } catch (e) {
    if (e instanceof BillingError) throw new HttpError(402, e.message);
    throw e;
  }
}
