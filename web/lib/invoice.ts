/**
 * GST tax invoices for plan purchases (India).
 *
 * - The seller's details (legal name, address, GSTIN, SAC code) are set by the admin on the Plans page.
 *   No invoices can be downloaded until they are.
 * - Invoice numbers run in sequence per financial year (April–March, India time): NC/26-27/0001 (≤ 16 characters).
 * - The app doesn't ask for the buyer's address, so the place of supply is the seller's state (IGST Act s.12(2)(b))
 *   and the tax is split into CGST + SGST.
 * - What's printed (seller and buyer) is fixed when the invoice is first issued; later edits don't change it.
 * - The PDF opens in the phone's browser, which doesn't have the app's login, so links are signed and expire.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Payment } from "./billing";

export type Seller = {
  legalName: string;
  address: string;
  gstin: string;
  /** Services Accounting Code printed on each line. */
  sac: string;
  email?: string;
  phone?: string;
  /** Start of invoice numbers, e.g. "NC" → NC/26-27/0001. */
  prefix: string;
};
export type Buyer = { username: string; name?: string; email?: string; phone?: string };
export type InvoiceDetails = { seller: Seller; buyer: Buyer };

export const DEFAULT_PREFIX = "NC";

/** GST state codes (the first two digits of a GSTIN). */
export const STATES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
  "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
  "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya",
  "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
  "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa",
  "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman and Nicobar Islands",
  "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh", "97": "Other Territory",
};

const GSTIN = /^(\d{2})[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** The seller's state from their GSTIN: { code: "24", name: "Gujarat" }. */
export function stateOf(gstin: string): { code: string; name: string } | null {
  const code = GSTIN.exec(gstin)?.[1];
  return code && STATES[code] ? { code, name: STATES[code] } : null;
}

/** What the admin saves on the Plans page. */
export const SellerIn = z.object({
  legalName: z.string().trim().min(2).max(120),
  address: z.string().trim().min(5).max(300),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((g) => stateOf(g) !== null),
  sac: z.string().trim().regex(/^\d{4,8}$/),
  email: z.union([z.literal(""), z.string().trim().max(100).pipe(z.email())]).optional(),
  phone: z.string().trim().max(30).optional(),
  prefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,4}$/),
});

export const sellerInError =
  "Check the invoice details: legal name, address, a valid 15-character GSTIN, a SAC code (4–8 digits) and an invoice prefix of 1–4 letters or digits.";

export const sellerReady = (s: Partial<Seller> | null | undefined): s is Seller => !!(s?.legalName && s.address && s.gstin && s.sac);

/** India's financial year for a moment, as "26-27" (April 2026 – March 2027). India has no daylight saving. */
export function financialYear(d: Date): string {
  const ist = new Date(d.getTime() + 330 * 60_000);
  const y = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
  const two = (n: number) => String(n % 100).padStart(2, "0");
  return `${two(y)}-${two(y + 1)}`;
}

export const formatInvoiceNo = (prefix: string, fy: string, n: number) => `${prefix}/${fy}/${String(n).padStart(4, "0")}`;

/** The amounts printed on the invoice, in paise. Intra-state: GST is split equally into CGST and SGST. */
export function taxBreakdown(p: Pick<Payment, "amount" | "gst" | "total" | "gstPercent">) {
  const rate = p.gstPercent ?? Math.round((p.gst * 10000) / (p.amount || 1)) / 100;
  const cgst = Math.floor(p.gst / 2);
  return { taxable: p.amount, rate, cgstRate: rate / 2, cgst, sgstRate: rate / 2, sgst: p.gst - cgst, total: p.total };
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen",
  "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function below100(n: number): string {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ""}`;
}
function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", r ? below100(r) : ""].filter(Boolean).join(" ");
}

/** Indian system (lakh, crore): 471882 paise → "Rupees Four Thousand Seven Hundred Eighteen and Eighty-Two Paise Only". */
export function amountInWords(paise: number): string {
  let r = Math.floor(paise / 100);
  const p = paise % 100;
  const parts: string[] = [];
  const crore = Math.floor(r / 1_00_00_000);
  r %= 1_00_00_000;
  const lakh = Math.floor(r / 1_00_000);
  r %= 1_00_000;
  const thousand = Math.floor(r / 1000);
  r %= 1000;
  if (crore) parts.push(`${below1000(crore)} Crore`);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (r) parts.push(below1000(r));
  const rupees = parts.join(" ") || "Zero";
  return `Rupees ${rupees}${p ? ` and ${below100(p)} Paise` : ""} Only`;
}

// ---------- Signed download links ----------

const LINK_HOURS = 24;
const sign = (id: string, exp: number, secret: string) => createHmac("sha256", secret).update(`invoice:${id}:${exp}`).digest("base64url");

/** A link to the invoice PDF that works without logging in, for 24 hours. */
export function invoiceLink(origin: string, paymentId: string, secret: string, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + LINK_HOURS * 3600;
  return `${origin}/billing/invoice/${encodeURIComponent(paymentId)}?exp=${exp}&sig=${sign(paymentId, exp, secret)}`;
}

export function verifyInvoiceLink(paymentId: string, exp: string | null, sig: string | null, secret: string, now = Date.now()): "ok" | "expired" | "bad" {
  const e = Number(exp);
  if (!secret || !Number.isInteger(e) || !sig) return "bad";
  const expected = Buffer.from(sign(paymentId, e, secret));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return "bad";
  return e * 1000 < now ? "expired" : "ok";
}
