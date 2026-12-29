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
        void deps.activity.logFor(p.username, { kind: "action", name: "plan_bought", detail: { plan: p.planName } });
        void deps.mailTriggers.planPurchased(p.id).catch(() => {});
      }
    } else if (link.status === "expired" || link.status === "cancelled") {
      await deps.billing.updatePayment(p.id, { status: "expired" });
    }
  } catch (e) {
    console.warn(`Couldn't check payment ${p.id}: ${(e as Error).message}`);
  }
}

/**
 * Asks Razorpay how the user's latest paid payments were made and whether any was refunded (refunds are made in
 * Razorpay's dashboard, so the server isn't told). Problems reaching Razorpay are ignored.
 */
export async function syncPaymentDetails(userId: string) {
  if (!deps.payments.configured()) return;
  const paid = (await deps.billing.payments(userId))
    .filter((p) => p.status === "paid" && p.providerPaymentId && !p.refunded)
    .filter((p) => !p.providerKey || p.providerKey === deps.payments.keyId)
    .slice(-10);
  await Promise.all(
    paid.map(async (p) => {
      try {
        const d = await deps.payments.fetchPayment(p.providerPaymentId!);
        await deps.billing.setPaymentDetails(p.id, d.method, d.refunded);
      } catch (e) {
        console.warn(`Couldn't check payment ${p.id}: ${(e as Error).message}`);
      }
    }),
  );
}

const sweep = globalThis as { __nokardPaymentSweep?: number };

/**
 * Settles payments left waiting after their link closed (the buyer cancelled or closed the page and never opened
 * the app again): asks Razorpay, which marks them paid or not paid. One still waiting a day later (no link,
 * a link from an older Razorpay key, or Razorpay unreachable) is marked not paid: a closed link can't take money.
 * Runs from the minute worker, at most every 10 minutes.
 */
export async function settleStalePayments(now = new Date()): Promise<void> {
  if (now.getTime() - (sweep.__nokardPaymentSweep ?? 0) < 10 * 60_000) return;
  sweep.__nokardPaymentSweep = now.getTime();
  const closed = new Date(now.getTime() - (LINK_MINUTES + 5) * 60_000);
  const giveUp = new Date(now.getTime() - 24 * 60 * 60_000);
  for (const p of await deps.billing.stalePayments(closed)) {
    await syncPayment(p, now);
    if (Date.parse(p.created) < giveUp.getTime() && (await deps.billing.payment(p.id))?.status === "created") {
      await deps.billing.updatePayment(p.id, { status: "expired" });
      console.log(`payment ${p.id}: never completed, marked not paid`);
    }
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
export async function chargeScan(username: string): Promise<"free" | "plan" | "unlimited"> {
  try {
    return await deps.billing.useScan(username);
  } catch (e) {
    if (e instanceof BillingError) throw new HttpError(402, e.message);
    throw e;
  }
}
