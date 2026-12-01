/**
 * "My card": a public contact page and .vcf download for a user's own details.
 * The details travel inside the link (?d=<base64url JSON>), so the server stores nothing.
 */
import { z } from "zod";

const field = z.string().trim().max(200).optional();
export const MyCard = z.object({
  n: z.string().trim().min(1).max(120), // name
  t: field, // title
  c: field, // company
  p: field, // phone
  e: field, // email
  w: field, // website
});
export type MyCard = z.infer<typeof MyCard>;

/** Decodes ?d=…; null when missing or invalid. */
export function decodeCard(d: unknown): MyCard | null {
  if (typeof d !== "string" || d.length > 3000) return null;
  try {
    const parsed = MyCard.safeParse(JSON.parse(Buffer.from(d, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function encodeCard(card: MyCard): string {
  return Buffer.from(JSON.stringify(card), "utf8").toString("base64url");
}

/** vCard 3.0 text (escapes , ; \ and newlines as the format requires). */
export function toVCard(c: MyCard): string {
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
  const parts = c.n.trim().split(/\s+/);
  const last = parts.length > 1 ? parts.pop()! : "";
  const first = parts.join(" ");
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${esc(last)};${esc(first)};;;`,
    `FN:${esc(c.n)}`,
    c.c ? `ORG:${esc(c.c)}` : "",
    c.t ? `TITLE:${esc(c.t)}` : "",
    c.p ? `TEL;TYPE=CELL:${esc(c.p)}` : "",
    c.e ? `EMAIL;TYPE=WORK:${esc(c.e)}` : "",
    c.w ? `URL:${esc(c.w.startsWith("http") ? c.w : `https://${c.w}`)}` : "",
    "END:VCARD",
  ];
  return lines.filter(Boolean).join("\r\n") + "\r\n";
}

const html = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** Mobile contact page with Save contact / Call / WhatsApp / Email buttons. */
export function cardPage(c: MyCard, d: string): string {
  const initials = c.n
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  const role = [c.t, c.c].filter(Boolean).join(" · ");
  const digits = (c.p ?? "").replace(/[^0-9]/g, "");
  const site = c.w ? (c.w.startsWith("http") ? c.w : `https://${c.w}`) : "";
  const btn = (href: string, label: string, primary = false) =>
    `<a class="btn${primary ? " primary" : ""}" href="${html(href)}">${html(label)}</a>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${html(c.n)}</title>
<style>
:root{--navy:#131b2e;--blue:#3459e6;--bg:#f3f4f8;--muted:#6b7280;--border:#e3e6ee}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:#111827}
main{max-width:440px;margin:0 auto;padding:20px 16px 32px}
.card{background:var(--navy);color:#fff;border-radius:22px;padding:24px}
.top{display:flex;gap:14px;align-items:center}
.av{width:56px;height:56px;border-radius:50%;background:var(--blue);display:grid;place-items:center;font-weight:800;font-size:20px;flex:none}
h1{margin:0;font-size:22px}.role{color:#c5cde0;margin-top:4px;font-size:14px}
.rows{margin-top:20px;display:grid;gap:10px;font-size:15px}.rows div{color:#c5cde0}.rows b{color:#fff;font-weight:600;word-break:break-word}
.btns{display:grid;gap:10px;margin-top:16px}
.btn{display:block;text-align:center;padding:15px;border-radius:14px;border:1px solid var(--border);background:#fff;color:#111827;text-decoration:none;font-weight:700}
.btn.primary{background:var(--blue);border-color:var(--blue);color:#fff}
.foot{color:var(--muted);text-align:center;font-size:12px;margin-top:20px}
</style></head><body><main>
<div class="card"><div class="top"><div class="av">${html(initials)}</div><div><h1>${html(c.n)}</h1>${role ? `<div class="role">${html(role)}</div>` : ""}</div></div>
<div class="rows">${c.p ? `<div>Phone <b>${html(c.p)}</b></div>` : ""}${c.e ? `<div>Email <b>${html(c.e)}</b></div>` : ""}${site ? `<div>Website <b>${html(c.w!)}</b></div>` : ""}</div></div>
<div class="btns">
${btn(`card.vcf?d=${d}`, "Save contact", true)}
${digits ? btn(`https://wa.me/${digits}`, "WhatsApp") : ""}
${c.p ? btn(`tel:${c.p.replace(/[^0-9+]/g, "")}`, "Call") : ""}
${c.e ? btn(`mailto:${c.e}`, "Email") : ""}
${site ? btn(site, "Website") : ""}
</div>
<div class="foot">Shared with NoCard</div>
</main></body></html>`;
}
