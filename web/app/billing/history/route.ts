import { syncPaymentDetails, syncPending } from "@/lib/checkout";
import { deps, json, publicOrigin, requireUser, route } from "@/lib/http";
import { invoiceLink, sellerReady } from "@/lib/invoice";

export const dynamic = "force-dynamic";

/**
 * The app's Purchase history: the user's paid plans, newest first, with the GST breakdown and Razorpay's
 * payment ID (for support or their accounts), and a link to its GST invoice PDF (null until the seller's invoice
 * details are set up in the admin panel). Each has a status ("paid", "refunded" or "failed") and how it was paid.
 * Failed and abandoned attempts are only included with ?failed=1: older apps would show them as paid.
 */
export const GET = route(async (req) => {
  const user = await requireUser(req);
  await syncPending(user.id); // a purchase just made in the browser shows up straight away
  await syncPaymentDetails(user.id);
  const withFailed = new URL(req.url).searchParams.get("failed") === "1";
  const invoicesReady = sellerReady(await deps.billing.invoiceSettings());
  const origin = publicOrigin(req);
  const purchases = (await deps.billing.payments(user.id))
    .filter((p) => p.status === "paid" || (withFailed && (p.status === "failed" || p.status === "expired")))
    .sort((a, b) => (b.paidAt ?? b.created).localeCompare(a.paidAt ?? a.created))
    .map((p) => ({
      id: p.id,
      planName: p.planName,
      status: p.status !== "paid" ? "failed" : p.refunded ? "refunded" : "paid",
      method: p.method ?? null,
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
