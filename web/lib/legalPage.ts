/** The public /terms and /privacy pages: the admin's text in a plain, readable layout that works on phones. */
import { HttpError, deps, route } from "./http";
import { type LegalKey, LEGAL_PAGES, fillLegalTokens, legalFill, legalTitle } from "./legal";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function page(key: LegalKey, html: string, updated: string | null, plans: boolean): string {
  const title = legalTitle(key);
  const other = LEGAL_PAGES.find((p) => p.key !== key)!;
  const date = updated ? new Date(updated).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }) : null;
  // Links between the two pages keep the version.
  const text = plans ? html : html.replace(/href="\/(terms|privacy)"/g, 'href="/$1?plans=0"');
  const body = text
    ? `<article>${text}</article>`
    : `<p class="empty">This page hasn't been published yet. Please check back soon.</p>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · NoKard</title>
<meta name="theme-color" content="#131b2e">
<style>
:root{--ink:#111827;--muted:#6b7280;--line:#e3e6ee;--bg:#f3f4f8;--navy:#131b2e;--blue:#3459e6}
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--bg);line-height:1.65}
header{background:var(--navy);color:#fff;padding:28px 20px 30px}
header div,main,footer{max-width:760px;margin:0 auto}
.brand{font-size:12px;font-weight:800;letter-spacing:1.4px;color:#93a8f5}
h1{margin:8px 0 4px;font-size:28px;line-height:1.25}
.updated{color:#c2cbe0;font-size:14px}
main{background:#fff;border:1px solid var(--line);border-radius:18px;padding:24px 22px;margin-top:-14px;margin-bottom:20px;overflow-wrap:anywhere}
article>:first-child{margin-top:0}
article h1,article h2{font-size:21px;margin:28px 0 8px;line-height:1.3}
article h3,article h4{font-size:17px;margin:22px 0 6px}
article p{margin:0 0 14px}
article ul,article ol{padding-left:24px;margin:0 0 14px}
article li{margin:4px 0}
article a{color:var(--blue)}
article blockquote{margin:0 0 14px;padding:4px 14px;border-left:3px solid var(--line);color:var(--muted)}
article hr{border:0;border-top:1px solid var(--line);margin:22px 0}
.empty{color:var(--muted);margin:0}
footer{padding:0 22px 32px;font-size:14px;color:var(--muted)}
footer a{color:var(--blue);text-decoration:none}
</style></head><body>
<header><div><div class="brand">NOKARD</div><h1>${esc(title)}</h1>${date ? `<div class="updated">Last updated ${esc(date)}</div>` : ""}</div></header>
<main>${body}</main>
<footer>See also our <a href="${other.path}${plans ? "" : "?plans=0"}">${esc(other.title)}</a>.</footer>
</body></html>`;
}

/** The GET handler for one of the pages. */
export const legalRoute = (key: LegalKey) =>
  route(async (req) => {
    // ?plans=0: the version for unlimited accounts, without anything about plans or payments.
    const plans = new URL(req.url).searchParams.get("plans") !== "0";
    const [p, fill] = await Promise.all([deps.legal.get(key), legalFill(deps.billing)]).catch(() => {
      throw new HttpError(503, "This page isn't available right now.");
    });
    return new Response(page(key, p.html ? fillLegalTokens(p.html, fill, { plans }) : "", p.html ? p.updated : null, plans), {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
    });
  });
