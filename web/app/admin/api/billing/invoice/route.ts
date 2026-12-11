import { HttpError, deps, json, readJson, requirePermission, route } from "@/lib/http";
import { SellerIn, sellerInError } from "@/lib/invoice";

/** Saves the seller's details printed on GST invoices. Invoices already issued keep the details they were issued with. */
export const PUT = route(async (req) => {
  const me = await requirePermission(req, "settings.manage");
  const parsed = SellerIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, sellerInError);
  const { email, phone, ...rest } = parsed.data;
  await deps.billing.setInvoiceSettings({ ...rest, ...(email ? { email } : {}), ...(phone ? { phone } : {}) });
  console.log(`admin ${me.username} updated the invoice details`);
  return json({ invoice: await deps.billing.invoiceSettings() });
});
