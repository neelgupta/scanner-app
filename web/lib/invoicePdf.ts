/** Draws a GST tax invoice as an A4 PDF. The numbers come from invoice.ts; this only lays them out. */
import { PDFDocument, type PDFFont, type PDFPage, StandardFonts, rgb } from "pdf-lib";
import type { Payment } from "./billing";
import { type InvoiceDetails, amountInWords, stateOf, taxBreakdown } from "./invoice";

const INK = rgb(0.07, 0.09, 0.15);
const MUTED = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.85, 0.87, 0.91);
const HEAD_BG = rgb(0.95, 0.96, 0.97);

const money = (paise: number) => (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const istDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });

export async function invoicePdf(payment: Payment, details: InvoiceDetails): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Tax invoice ${payment.invoiceNo}`);
  doc.setAuthor(details.seller.legalName);
  const page = doc.addPage([595.28, 841.89]); // A4
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  // The standard fonts only have Latin characters: anything else (e.g. a name in Devanagari) prints as "?".
  const charset = new Set(regular.getCharacterSet());
  const safe = (s: string) => [...s].map((c) => (charset.has(c.codePointAt(0)!) ? c : "?")).join("");

  const pen = new Pen(page, regular, bold, safe);
  const { seller, buyer } = details;
  const state = stateOf(seller.gstin);
  const placeOfSupply = state ? `${state.name} (${state.code})` : "—";
  const t = taxBreakdown(payment);
  const L = 40;
  const R = 555;

  // Seller (left) and invoice facts (right).
  let y = 795;
  pen.text("TAX INVOICE", R, y, { size: 16, bold: true, align: "right" });
  pen.text(seller.legalName, L, y, { size: 15, bold: true, width: 330 });
  y -= 20;
  let left = y;
  for (const line of seller.address.split(/\r?\n/)) left = pen.wrapped(line, L, left, 300, 9);
  left = pen.wrapped(`GSTIN: ${seller.gstin}`, L, left, 300, 9, true);
  if (state) left = pen.wrapped(`State: ${state.name} (code ${state.code})`, L, left, 300, 9);
  const contact = [seller.email, seller.phone].filter(Boolean).join("  ·  ");
  if (contact) left = pen.wrapped(contact, L, left, 300, 9);

  let right = y;
  for (const [k, v] of [
    ["Invoice no.", payment.invoiceNo ?? ""],
    ["Invoice date", istDate(payment.paidAt ?? payment.created)],
    ["Place of supply", placeOfSupply],
    ["Reverse charge", "No"],
  ]) {
    pen.text(k, 370, right, { size: 9, color: MUTED });
    pen.text(v, R, right, { size: 9, bold: true, align: "right" });
    right -= 14;
  }
  y = Math.min(left, right) - 10;
  pen.rule(L, R, y);

  // Buyer.
  y -= 18;
  pen.text("BILL TO", L, y, { size: 8, bold: true, color: MUTED });
  y -= 14;
  pen.text(buyer.name || buyer.username, L, y, { size: 11, bold: true });
  y -= 13;
  for (const line of [buyer.email ?? (buyer.username.includes("@") ? buyer.username : ""), buyer.phone ?? "", "GSTIN: Unregistered (consumer)"]) {
    if (!line) continue;
    pen.text(line, L, y, { size: 9 });
    y -= 12;
  }

  // Line items.
  y -= 12;
  const cols = { no: L + 8, desc: L + 34, sac: 330, qty: 400, value: R - 8 };
  page.drawRectangle({ x: L, y: y - 6, width: R - L, height: 20, color: HEAD_BG });
  pen.text("#", cols.no, y, { size: 8, bold: true });
  pen.text("Description", cols.desc, y, { size: 8, bold: true });
  pen.text("SAC", cols.sac, y, { size: 8, bold: true });
  pen.text("Qty", cols.qty, y, { size: 8, bold: true });
  pen.text("Taxable value (INR)", cols.value, y, { size: 8, bold: true, align: "right" });
  y -= 22;
  pen.text("1", cols.no, y, { size: 10 });
  const after = pen.wrapped(`NoCard ${payment.planName} plan subscription`, cols.desc, y, 280, 10);
  pen.text(seller.sac, cols.sac, y, { size: 10 });
  pen.text("1", cols.qty, y, { size: 10 });
  pen.text(money(t.taxable), cols.value, y, { size: 10, align: "right" });
  y = after - 6;
  pen.rule(L, R, y);

  // Totals.
  y -= 18;
  const total = (label: string, value: string, strong = false) => {
    pen.text(label, 360, y, { size: strong ? 11 : 9.5, bold: strong, color: strong ? INK : MUTED });
    pen.text(value, cols.value, y, { size: strong ? 11 : 9.5, bold: strong, align: "right" });
    y -= strong ? 18 : 15;
  };
  const pct = (n: number) => `${Number(n.toFixed(2))}%`;
  total("Taxable value", money(t.taxable));
  total(`CGST @ ${pct(t.cgstRate)}`, money(t.cgst));
  total(`SGST @ ${pct(t.sgstRate)}`, money(t.sgst));
  pen.rule(360, R, y + 9);
  y -= 4;
  total("Total (INR)", money(t.total), true);

  y -= 4;
  pen.text("Amount in words", L, y, { size: 8, bold: true, color: MUTED });
  y = pen.wrapped(amountInWords(t.total), L, y - 13, R - L, 10, true) - 10;

  pen.text("Payment", L, y, { size: 8, bold: true, color: MUTED });
  y -= 13;
  const paid = `Paid online via Razorpay on ${istDate(payment.paidAt ?? payment.created)}.${
    payment.providerPaymentId ? ` Payment ID ${payment.providerPaymentId}.` : ""
  } Order reference ${payment.id}.`;
  y = pen.wrapped(paid, L, y, R - L, 9);

  pen.text("This is a computer-generated invoice and does not need a signature.", 297.6, 50, { size: 8, color: MUTED, align: "center" });
  return doc.save();
}

/** Small drawing helper: text with alignment, word wrapping and rules. */
class Pen {
  constructor(
    private page: PDFPage,
    private regular: PDFFont,
    private bold: PDFFont,
    private safe: (s: string) => string,
  ) {}

  text(s: string, x: number, y: number, o: { size: number; bold?: boolean; color?: ReturnType<typeof rgb>; align?: "left" | "right" | "center"; width?: number }) {
    const font = o.bold ? this.bold : this.regular;
    let str = this.safe(s);
    if (o.width && font.widthOfTextAtSize(str, o.size) > o.width) {
      while (str.length > 1 && font.widthOfTextAtSize(`${str}…`, o.size) > o.width) str = str.slice(0, -1);
      str = `${str}…`;
    }
    const w = font.widthOfTextAtSize(str, o.size);
    const at = o.align === "right" ? x - w : o.align === "center" ? x - w / 2 : x;
    this.page.drawText(str, { x: at, y, size: o.size, font, color: o.color ?? INK });
  }

  /** Draws s wrapped to width; returns the y for the next line. */
  wrapped(s: string, x: number, y: number, width: number, size: number, bold = false): number {
    const font = bold ? this.bold : this.regular;
    let line = "";
    for (const word of this.safe(s).split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(next, size) > width) {
        this.text(line, x, y, { size, bold });
        y -= size + 3;
        line = word;
      } else line = next;
    }
    if (line) {
      this.text(line, x, y, { size, bold });
      y -= size + 3;
    }
    return y;
  }

  rule(x1: number, x2: number, y: number) {
    this.page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: 0.7, color: LINE });
  }
}
