import { HttpError, deps, route } from "@/lib/http";
import { verifyInvoiceLink } from "@/lib/invoice";
import { invoicePdf } from "@/lib/invoicePdf";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * The GST invoice PDF for a paid purchase. Opened from the app (or the admin panel) in the browser, which has no
 * login, so the link carries a signature that expires (see invoiceLink in lib/invoice.ts).
 */
export const GET = route(async (req, ctx: Ctx) => {
  const id = decodeURIComponent((await ctx.params).id);
  const q = new URL(req.url).searchParams;
  const check = verifyInvoiceLink(id, q.get("exp"), q.get("sig"), deps.sessionSecret);
  if (check === "expired") throw new HttpError(410, "This invoice link has expired. Open Purchase history in the app again.");
  if (check !== "ok") throw new HttpError(403, "This invoice link isn't valid.");
  const inv = await deps.billing.invoice(id);
  if (!inv) throw new HttpError(404, "No invoice for this payment.");
  if (!inv.details) throw new HttpError(409, "Invoices aren't available yet. Please try again later.");
  const pdf = await invoicePdf(inv.payment, inv.details);
  const file = `Invoice-${inv.payment.invoiceNo!.replace(/\//g, "-")}.pdf`;
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
});
