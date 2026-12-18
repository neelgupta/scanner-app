/**
 * The Terms & Conditions and Privacy Policy pages: written in the admin panel (Legal pages), shown to anyone at
 * /terms and /privacy, and linked from the login and sign-up screens (web and app) and the app's My Plan page.
 * Kept in the settings table (key 'legal'), one entry per page.
 */
import type { Db } from "./db";
import { DEFAULT_LEGAL, DEFAULTS_UPDATED } from "./legalDefaults";

export const LEGAL_PAGES = [
  { key: "terms", title: "Terms & Conditions", path: "/terms" },
  { key: "privacy", title: "Privacy Policy", path: "/privacy" },
] as const;

export type LegalKey = (typeof LEGAL_PAGES)[number]["key"];
/** isDefault: nobody has saved this page yet, so it's the starter text (lib/legalDefaults.ts). */
export type LegalPage = { title: string; html: string; updated: string | null; updatedBy: string | null; isDefault: boolean };

/** The placeholders a page can use; they're filled in when it's shown. */
export const LEGAL_TOKENS = [
  { token: "{{company}}", help: "your legal business name (Settings → GST invoices), or NoKard" },
  { token: "{{contact}}", help: "a block with your business name, address, email and phone (Settings → GST invoices)" },
  { token: "{{email}}", help: "your business email (Settings → GST invoices)" },
  { token: "{{free_scans}}", help: "how many free scans a new user gets (Settings → Free scans)" },
  { token: "{{plans}} {{/plans}}", help: "put text about plans, prices or payments between these: unlimited accounts get the page without it" },
] as const;

export type LegalFill = { legalName?: string; address?: string; email?: string; phone?: string; freeScans: number };

const escText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The business details the placeholders use, as set in Settings now. */
export async function legalFill(billing: {
  invoiceSettings(): Promise<{ legalName?: string; address?: string; email?: string; phone?: string }>;
  settings(): Promise<{ freeScans: number }>;
}): Promise<LegalFill> {
  const [seller, settings] = await Promise.all([billing.invoiceSettings(), billing.settings()]);
  return { legalName: seller.legalName, address: seller.address, email: seller.email, phone: seller.phone, freeScans: settings.freeScans };
}

/**
 * Text between {{plans}} and {{/plans}} is about plans and payments: kept (without the markers) on the normal page,
 * left out for unlimited accounts (plans: false). A marker alone in a paragraph goes with its paragraph, and lists or
 * paragraphs left empty are removed.
 */
export function planBlocks(html: string, plans: boolean): string {
  const open = /(?:<p>\s*)?\{\{plans\}\}(?:\s*<\/p>)?/g;
  const close = /(?:<p>\s*)?\{\{\/plans\}\}(?:\s*<\/p>)?/g;
  const block = /(?:<p>\s*)?\{\{plans\}\}(?:\s*<\/p>)?[\s\S]*?(?:<p>\s*)?\{\{\/plans\}\}(?:\s*<\/p>)?/g;
  const out = (plans ? html : html.replace(block, "")).replace(open, "").replace(close, "");
  return out.replace(/<(p|li|h[1-4])>\s*(?:<br>)?\s*<\/\1>/g, "").replace(/<(ul|ol)>\s*<\/\1>/g, "");
}

/** The page's placeholders filled in from the business details (left out parts that aren't set up). */
export function fillLegalTokens(html: string, f: LegalFill, opts: { plans?: boolean } = {}): string {
  html = planBlocks(html, opts.plans !== false);
  const company = f.legalName?.trim() || "NoKard";
  const email = f.email?.trim();
  const phone = f.phone?.trim();
  const contact = [
    `<strong>${escText(company)}</strong>`,
    ...(f.address?.trim() ? [escText(f.address.trim()).replace(/\n/g, "<br>")] : []),
    ...(email ? [`Email: <a href="mailto:${escText(email)}">${escText(email)}</a>`] : []),
    ...(phone ? [`Phone: <a href="tel:${escText(phone.replace(/[^0-9+]/g, ""))}">${escText(phone)}</a>`] : []),
    ...(!email && !phone ? ["Our contact details will be published here shortly."] : []),
  ].join("<br>");
  return html
    .replace(/<p>\s*\{\{contact\}\}\s*<\/p>|\{\{contact\}\}/g, `<p>${contact}</p>`)
    .replace(/\{\{company\}\}/g, escText(company))
    .replace(/\{\{email\}\}/g, email ? `<a href="mailto:${escText(email)}">${escText(email)}</a>` : "our support email")
    .replace(/\{\{free_scans\}\}/g, String(f.freeScans));
}

export const isLegalKey = (k: string): k is LegalKey => LEGAL_PAGES.some((p) => p.key === k);
export const legalTitle = (k: LegalKey) => LEGAL_PAGES.find((p) => p.key === k)!.title;

/** Tags the editor makes (and a few more a pasted policy may use); everything else is dropped, its text kept. */
const ALLOWED = new Set(["p", "br", "h1", "h2", "h3", "h4", "strong", "b", "em", "i", "u", "s", "ul", "ol", "li", "a", "blockquote", "hr", "div", "span"]);

/**
 * The page's HTML made safe to show publicly: only the tags above, no attributes except a link's address (http,
 * https, mailto, tel, # or a path on this site), and links open in a new tab.
 */
export function cleanLegalHtml(input: string): string {
  return input
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|object|template|noscript|svg|math|textarea|select)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<\/?([a-z][a-z0-9]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi, (whole, rawTag: string, attrs: string) => {
      const tag = rawTag.toLowerCase();
      if (!ALLOWED.has(tag)) return "";
      if (whole.startsWith("</")) return tag === "br" || tag === "hr" ? "" : `</${tag}>`;
      // Google Docs wraps a whole paste in <b style="font-weight:normal">: not bold (its stray </b> does nothing).
      if ((tag === "b" || tag === "strong") && /font-weight:\s*(normal|[1-4]00)\b/i.test(attrs)) return "";
      if (tag !== "a") return `<${tag}>`;
      const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
      const url = (href?.[1] ?? href?.[2] ?? href?.[3] ?? "").trim().replace(/"/g, "&quot;");
      if (/^(#|\/(?!\/))/.test(url)) return `<a href="${url}">`; // on this page, or this site (/privacy)
      if (!/^(https?:|mailto:|tel:)/i.test(url)) return "<a>";
      return `<a href="${url}" target="_blank" rel="noopener nofollow">`;
    })
    .replace(/<[a-z!?/][^>]*$/i, ""); // a tag left open at the very end
}

/** True when the page has no words in it (an empty editor leaves "<p><br></p>"). */
export const isBlank = (html: string) => !html.replace(/<[^>]*>/g, "").replace(/&nbsp;|\s/g, "");

export class LegalStore {
  constructor(private readonly db: Db) {}

  async all(): Promise<Record<LegalKey, LegalPage>> {
    const [r] = await this.db.query("select value from settings where key = 'legal'");
    const stored = (r?.value ?? {}) as Partial<Record<LegalKey, Partial<LegalPage>>>;
    return Object.fromEntries(
      LEGAL_PAGES.map((p) => {
        const s = stored[p.key];
        if (!s) return [p.key, { title: p.title, html: DEFAULT_LEGAL[p.key], updated: DEFAULTS_UPDATED, updatedBy: null, isDefault: true }];
        return [p.key, { title: p.title, html: s.html ?? "", updated: s.updated ?? null, updatedBy: s.updatedBy ?? null, isDefault: false }];
      }),
    ) as Record<LegalKey, LegalPage>;
  }

  async get(key: LegalKey): Promise<LegalPage> {
    return (await this.all())[key];
  }

  /** Saves one page (its HTML cleaned); the other is left as it is. */
  async save(key: LegalKey, html: string, by: string): Promise<LegalPage> {
    const clean = cleanLegalHtml(html);
    const entry = { html: isBlank(clean) ? "" : clean, updated: new Date().toISOString(), updatedBy: by };
    await this.db.query(
      `insert into settings (key, value) values ('legal', jsonb_build_object($1::text, $2::jsonb))
       on conflict (key) do update set value = settings.value || excluded.value`,
      [key, JSON.stringify(entry)],
    );
    return { title: legalTitle(key), ...entry, isDefault: false };
  }
}
