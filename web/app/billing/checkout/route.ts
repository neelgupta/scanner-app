import { z } from "zod";
import { priceWithGst } from "@/lib/billing";
import { LINK_MINUTES } from "@/lib/checkout";
import { HttpError, deps, json, publicOrigin, readJson, requireUser, route } from "@/lib/http";

const CheckoutIn = z.object({ planId: z.string().min(1).max(64) });

/** Starts buying a plan: returns a Razorpay payment link for its price + GST, which the app opens in the browser. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  if (user.admin) throw new HttpError(400, "Admins don't need a plan.");
  if ((await deps.billing.status(user.username)).unlimited) throw new HttpError(400, "This account doesn't need a plan.");
  const parsed = CheckoutIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Choose a plan.");
  const plan = await deps.billing.plan(parsed.data.planId);
  if (!plan?.active) throw new HttpError(404, "This plan isn't available any more. Pull down to refresh.");
  if (!deps.payments.configured()) throw new HttpError(503, "Online payment isn't set up yet. Contact support to buy a plan.");

  // Tapping Buy again shortly after reuses the same link instead of making another,
  // but only one made with the current Razorpay key (after a key change, a new link is made).
  const { amount, gst, total } = priceWithGst(plan.price, plan.gstPercent);
  const recent = (await deps.billing.payments(user.id)).find(
    (p) =>
      p.providerKey === deps.payments.keyId &&
      p.planId === plan.id &&
      p.status === "created" &&
      p.total === total &&
      p.linkUrl &&
      Date.now() - Date.parse(p.created) < (LINK_MINUTES - 15) * 60_000,
  );
  if (recent) return json({ paymentId: recent.id, url: recent.linkUrl });

  const payment = await deps.billing.addPayment({
    username: user.username,
    userId: user.id,
    planId: plan.id,
    planName: plan.name,
    amount,
    gst,
    gstPercent: plan.gstPercent,
    total,
    provider: "razorpay",
    providerKey: deps.payments.keyId,
  });
  let link;
  try {
    link = await deps.payments.createLink({
      referenceId: payment.id,
      amount: total,
      description: `NoKard ${plan.name} plan (${plan.durationDays} days), incl. ${plan.gstPercent}% GST`,
      customer: { name: user.name, email: user.email, contact: user.phone },
      callbackUrl: `${publicOrigin(req)}/billing/return`,
      expiresAt: new Date(Date.now() + LINK_MINUTES * 60_000),
    });
  } catch (e) {
    await deps.billing.updatePayment(payment.id, { status: "failed" });
    console.error(`checkout for ${user.username}: ${(e as Error).message}`);
    throw new HttpError(502, "Couldn't start the payment. Try again in a minute.");
  }
  await deps.billing.updatePayment(payment.id, { linkId: link.id, linkUrl: link.url });
  console.log(`checkout ${payment.id}: ${user.username} → ${plan.name}`);
  return json({ paymentId: payment.id, url: link.url });
});
