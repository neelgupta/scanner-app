import { syncPayment } from "@/lib/checkout";
import { deps } from "@/lib/http";

export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title: string, message: string, ok: boolean) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="robots" content="noindex">
<style>body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f3f4f8;color:#111827;display:grid;place-items:center;min-height:100vh;padding:16px;box-sizing:border-box}
.c{background:#fff;border:1px solid #e3e6ee;border-radius:18px;padding:28px 24px;max-width:420px;text-align:center}
.i{width:56px;height:56px;border-radius:50%;display:grid;place-items:center;margin:0 auto 14px;font-size:28px;color:#fff;background:${ok ? "#15803d" : "#b45309"}}
h1{font-size:22px;margin:0 0 8px}p{color:#6b7280;margin:0;line-height:1.5}</style></head>
<body><div class="c"><div class="i">${ok ? "✓" : "!"}</div><h1>${esc(title)}</h1><p>${esc(message)}</p></div></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

/**
 * Razorpay sends the buyer here after paying. The signature proves the details came from Razorpay;
 * then the plan starts. (If they never get here, the app's next check with Razorpay starts it instead.)
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const ret = {
    linkId: q.get("razorpay_payment_link_id") ?? "",
    referenceId: q.get("razorpay_payment_link_reference_id") ?? "",
    status: q.get("razorpay_payment_link_status") ?? "",
    paymentId: q.get("razorpay_payment_id") ?? "",
    signature: q.get("razorpay_signature") ?? "",
  };
  const payment = await deps.billing.payment(ret.referenceId);
  if (!payment || payment.linkId !== ret.linkId || !deps.payments.verifyReturn(ret))
    return page("Payment not confirmed", "We couldn't confirm this payment. If money was taken, open the app's Plans screen; it checks again. Otherwise contact support.", false);

  if (ret.status === "paid") {
    if (await deps.billing.markPaid(payment.id, ret.paymentId)) {
      console.log(`payment ${payment.id}: ${payment.username} bought ${payment.planName}`);
      void deps.activity.logFor(payment.username, { kind: "action", name: "plan_bought", detail: { plan: payment.planName } });
      void deps.mailTriggers.planPurchased(payment.id).catch(() => {});
    }
    return page("Payment received", `Your ${payment.planName} plan is active. Go back to the NoKard app to keep scanning.`, true);
  }
  await syncPayment(payment);
  void deps.activity.logFor(payment.username, { kind: "action", name: "payment_failed", detail: { plan: payment.planName } });
  return page("Payment not completed", "The payment didn't go through. Go back to the NoKard app and try again.", false);
}
