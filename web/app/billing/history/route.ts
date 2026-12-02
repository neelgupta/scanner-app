import { syncPending } from "@/lib/checkout";
import { deps, json, publicOrigin, requireUser, route } from "@/lib/http";
import { invoiceLink, sellerReady } from "@/lib/invoice";

export const dynamic = "force-dynamic";

/**
 * The app's Purchase history: the user's paid plans, newest first, with the GST breakdown and Razorpay's
 * payment ID (for support or their accounts), and a link to its GST invoice PDF (null until the seller's invoice
 * details are set up in the admin panel). Unfinished and failed payment attempts aren't shown.
 */
export const GET = route(async (req) => {
  const user = await requireUser(req);
  await syncPending(user.username); // a purchase just made in the browser shows up straight away
  const invoicesReady = sellerReady(await deps.billing.invoiceSettings());
  const origin = publicOrigin(req);
  const purchases = (await deps.billing.payments(user.username))
    .filter((p) => p.status === "paid")
    .sort((a, b) => (b.paidAt ?? b.created).localeCompare(a.paidAt ?? a.created))
    .map((p) => ({
      id: p.id,
      planName: p.planName,
      amount: p.amount,
      gst: p.gst,
      total: p.total,
      paidAt: p.paidAt ?? p.created,
      paymentId: p.providerPaymentId ?? null,
      invoiceNo: p.invoiceNo ?? null,
      invoiceUrl: p.invoiceNo && invoicesReady ? invoiceLink(origin, p.id, deps.sessionSecret) : null,
    }));
  return json({ purchases });
});
