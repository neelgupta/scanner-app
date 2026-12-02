import { LINK_MINUTES, pendingPayments, planView, syncPending } from "@/lib/checkout";
import { deps, json, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * The app's Plans screen: the user's allowance, the plans on offer, and whether online payment is set up.
 * Also checks any payment still waiting with Razorpay, so a plan bought in the browser shows up here.
 */
export const GET = route(async (req) => {
  const user = await requireUser(req);
  await syncPending(user.username);
  const now = Date.now();
  const open = (await pendingPayments(user.username)).find((p) => p.linkUrl && now - Date.parse(p.created) < LINK_MINUTES * 60_000);
  return json({
    plan: await deps.billing.status(user.username),
    plans: (await deps.billing.plans()).filter((p) => p.active).map(planView),
    paymentsEnabled: deps.payments.configured(),
    pending: open ? { id: open.id, planId: open.planId, url: open.linkUrl } : null,
  });
});
