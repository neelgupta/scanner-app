/**
 * Checks the AI's reading of a card against the OCR text of the same photo. The AI reads the photo itself (fast, and
 * good at which line is what), but can slip a digit or a letter; the OCR copies what's printed exactly. Phone numbers,
 * emails and the website the AI gives are compared with what the OCR found:
 * - phones: OCR is very reliable with digits, so a number one or two digits off from one the OCR saw is replaced;
 * - emails and website: OCR can slip letters too (rn for m), so the OCR's version is only taken when its domain is
 *   confirmed: it appears in another email or web address on the card, or it's a common mail domain (gmail.com).
 * Anything the OCR doesn't have is left as the AI read it. A company the AI missed is taken from an OCR line that
 * spells the email or website domain.
 */
import type { CardData } from "./schema";

/** Edit distance (insertions, deletions, substitutions). */
export function distance(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

const digits = (s: string) => s.replace(/\D/g, "");

/** Phone-like runs in the OCR text, e.g. "+91 98250 12345" or "(079) 2658-1234", as printed and as digits. */
function ocrPhones(text: string): { printed: string; digits: string }[] {
  const out: { printed: string; digits: string }[] = [];
  for (const line of text.split("\n")) {
    // Two numbers on one line are usually split by "/", "," or a wide gap.
    for (const part of line.split(/[\/,|]|\s{3,}/)) {
      for (const m of part.matchAll(/\+?\d[\d\s\-().]{5,}\d/g)) {
        const d = digits(m[0]);
        if (d.length >= 7 && d.length <= 15) out.push({ printed: m[0].trim(), digits: d });
      }
    }
  }
  return out;
}

/** The OCR's version of a phone the AI read, if the AI's looks like a misread of it; else the AI's. */
function checkPhone(ai: string, ocr: { printed: string; digits: string }[]): string {
  const a = digits(ai);
  if (a.length < 7 || !ocr.length) return ai;
  // Same number: the AI's is fine. The card prints it with a country code the AI left out: the card's (+91…).
  if (ocr.some((o) => o.digits === a)) return ai;
  const fuller = ocr.find((o) => o.digits.length > a.length && o.digits.endsWith(a) && o.printed.startsWith("+"));
  if (fuller && a.length >= 8) return `+${fuller.digits}`;
  // The same with/without a country code or a leading 0 otherwise: the AI's is fine.
  if (ocr.some((o) => o.digits.length >= 8 && (a.endsWith(o.digits) || o.digits.endsWith(a)))) return ai;
  let best: { printed: string; digits: string } | undefined;
  let bestD = Infinity;
  for (const o of ocr) {
    const d = distance(a, o.digits);
    if (d < bestD) [best, bestD] = [o, d];
  }
  if (!best || bestD > 2) return ai; // Not a near miss: a number the OCR didn't see, keep it.
  return best.printed.startsWith("+") ? `+${best.digits}` : best.digits;
}

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
const SITE = /(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/[^\s]*)?/gi;
const bareSite = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");

const MAIL_DOMAINS = new Set(["gmail.com", "yahoo.com", "yahoo.co.in", "outlook.com", "hotmail.com", "rediffmail.com", "icloud.com", "live.com"]);
const domainOf = (s: string) => bareSite(s.includes("@") ? s.split("@").pop()! : s).split("/")[0];

/**
 * The OCR's version of an email or website if the AI's is a few characters off from one the OCR saw, and the OCR's
 * domain is confirmed (`confirmed` says whether a domain is); otherwise the AI's.
 */
function checkText(ai: string, found: string[], norm: (s: string) => string, maxD: number, confirmed: (domain: string) => boolean): string {
  const a = norm(ai);
  if (!a || !found.length || found.some((f) => norm(f) === a)) return ai;
  let best = "";
  let bestD = Infinity;
  for (const f of found) {
    const d = distance(a, norm(f));
    if (d < bestD) [best, bestD] = [f, d];
  }
  return bestD <= maxD && confirmed(domainOf(best)) ? best : ai;
}

/** The AI's card with phones, emails and website checked against the OCR text. Returns the card and what changed. */
export function checkAgainstOcr(card: CardData, ocrText: string): { card: CardData; fixed: string[] } {
  // OCR sometimes puts spaces inside emails and web addresses ("name @ site.com"): look at the text without them too.
  const tight = ocrText.replace(/\s*([@.])\s*/g, "$1");
  // "www.name@site.com" happens when OCR joins two lines: the email is what's after "www.".
  const emails = [...new Set([...tight.matchAll(EMAIL)].map((m) => m[0].replace(/^www\./i, "")))];
  // Web addresses, looked for with the emails taken out (so "name@site.com" doesn't also count as "site.com").
  const sites = [...new Set([...tight.replace(EMAIL, " ").matchAll(SITE)].map((m) => m[0]))];
  const phones = ocrPhones(ocrText);
  // A domain is confirmed when the OCR saw it in two addresses (email + website, two emails), or it's a mail service.
  const seen = new Map<string, number>();
  for (const d of [...emails, ...sites].map(domainOf)) seen.set(d, (seen.get(d) ?? 0) + 1);
  const confirmed = (d: string) => MAIL_DOMAINS.has(d) || (seen.get(d) ?? 0) >= 2;
  const fixed: string[] = [];
  const note = (field: string, from: string, to: string) => {
    if (from !== to) fixed.push(`${field} ${from} → ${to}`);
    return to;
  };
  const out: CardData = {
    ...card,
    phones: card.phones.map((p) => note("phone", p, checkPhone(p, phones))),
    emails: card.emails.map((e) => note("email", e, checkText(e, emails, (s) => s.toLowerCase(), 3, confirmed))),
    website: card.website ? note("website", card.website, checkText(card.website, sites, bareSite, 2, confirmed)) : card.website,
  };
  // No company: the OCR may have it as a line spelling the email/website domain ("Secure Home Solutions" for
  // securehomesolutions.in), which the AI took for part of the logo. Not for mail services like gmail.com.
  if (!out.business) {
    const labels = [...out.emails, ...(out.website ? [out.website] : [])]
      .map(domainOf)
      .filter((d) => d && !MAIL_DOMAINS.has(d))
      .map((d) => d.split(".")[0].replace(/[^a-z0-9]/g, ""))
      .filter((l) => l.length >= 5);
    const squash = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
    const line = ocrText
      .split("\n")
      .map((l) => l.trim())
      .find((l) => {
        const q = squash(l);
        // The whole domain name spelled out, maybe with "Pvt Ltd" and the like after it.
        return q.length >= 5 && /[a-z]/i.test(l) && !l.includes("@") && !/www\.|\.(com|in|net|org)\b/i.test(l) &&
          labels.some((lab) => q === lab || (q.startsWith(lab) && q.length <= lab.length + 15));
      });
    if (line) {
      out.business = line;
      fixed.push(`business (empty) → ${line}`);
    }
  }
  return { card: out, fixed };
}

