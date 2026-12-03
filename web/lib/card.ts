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
  u: z.string().trim().max(64).optional(), // the NoCard username: the page shows their current profile photo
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
/** Icons (24×24 paths): Material icons, and the WhatsApp logo. */
const ICON = {
  phone:
    "M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z",
  mail: "M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z",
  web: "M12 2a10 10 0 100 20 10 10 0 000-20zm6.93 6h-2.95a15.6 15.6 0 00-1.38-3.56A8.03 8.03 0 0118.93 8zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14A8.2 8.2 0 014 12c0-.69.1-1.36.26-2h3.38a16.5 16.5 0 000 4H4.26zm.82 2h2.95c.32 1.25.78 2.45 1.38 3.56A7.99 7.99 0 015.08 16zM8.03 8H5.08a7.99 7.99 0 014.33-3.56C8.81 5.55 8.35 6.75 8.03 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66a14.7 14.7 0 010-4h4.68a14.7 14.7 0 010 4zm.25 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95a8.03 8.03 0 01-4.33 3.56zM16.36 14a16.5 16.5 0 000-4h3.38c.16.64.26 1.31.26 2s-.1 1.36-.26 2h-3.38z",
  save: "M15 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2H6zm9 4c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z",
  work: "M20 6h-4V4c0-1.11-.89-2-2-2h-4c-1.11 0-2 .89-2 2v2H4c-1.11 0-1.99.89-1.99 2L2 19c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-6 0h-4V4h4v2z",
  whatsapp:
    "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z",
};
const svg = (path: string, size = 22) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path fill="currentColor" d="${path}"/></svg>`;

/**
 * The page someone sees after scanning a "My card" QR: a colourful header with the photo (or initials), the
 * contact details as tappable rows, and buttons with icons (Save contact, WhatsApp, Call, Email, Website).
 * `photoUrl` is the person's current profile photo, if they have one.
 */
export function cardPage(c: MyCard, d: string, photoUrl?: string | null): string {
  const initials = c.n
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  const digits = (c.p ?? "").replace(/[^0-9]/g, "");
  const tel = (c.p ?? "").replace(/[^0-9+]/g, "");
  const site = c.w ? (c.w.startsWith("http") ? c.w : `https://${c.w}`) : "";
  const siteLabel = (c.w ?? "").replace(/^https?:\/\//, "").replace(/\/$/, "");

  const row = (href: string, cls: string, icon: string, label: string, value: string) =>
    `<a class="row" href="${html(href)}"><span class="ic ${cls}">${svg(icon, 20)}</span><span class="rt"><small>${html(label)}</small><b>${html(value)}</b></span></a>`;
  const action = (href: string, cls: string, icon: string, label: string, extra = "") =>
    `<a class="act ${cls}" href="${html(href)}"${extra}>${svg(icon)}<span>${html(label)}</span></a>`;

  const actions = [
    digits ? action(`https://wa.me/${digits}`, "wa", ICON.whatsapp, "WhatsApp", ' target="_blank" rel="noopener"') : "",
    tel ? action(`tel:${tel}`, "call", ICON.phone, "Call") : "",
    c.e ? action(`mailto:${c.e}`, "mail", ICON.mail, "Email") : "",
    site ? action(site, "web", ICON.web, "Website", ' target="_blank" rel="noopener"') : "",
  ].filter(Boolean);

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${html(c.n)}${c.c ? ` · ${html(c.c)}` : ""}</title>
<meta name="theme-color" content="#131b2e">
<style>
:root{--ink:#111827;--muted:#6b7280;--line:#e3e6ee;--bg:#f3f4f8;--navy:#131b2e;--blue:#3459e6;--blue-soft:#e7ecfd}
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--bg);min-height:100vh}
main{max-width:440px;margin:0 auto;padding:16px 16px 28px}
.card{background:#fff;border-radius:24px;overflow:hidden;border:1px solid var(--line);box-shadow:0 10px 30px rgba(17,24,39,.08)}
.hero{position:relative;padding:24px 22px 70px;color:#fff;text-align:center;background:var(--navy);overflow:hidden}
.hero::before{content:"";position:absolute;width:170px;height:170px;right:-60px;top:-70px;border-radius:50%;border:22px solid #223154}
.brand{position:relative;font-size:11.5px;font-weight:800;letter-spacing:1.4px;color:#93a8f5}
.who{position:relative;text-align:center;margin-top:-56px;padding:0 22px}
.av{width:108px;height:108px;border-radius:50%;margin:0 auto;border:5px solid #fff;box-shadow:0 6px 18px rgba(17,24,39,.15);
  object-fit:cover;display:grid;place-items:center;font-size:36px;font-weight:800;color:#fff;background:var(--blue)}
h1{margin:14px 0 4px;font-size:24px;line-height:1.2}
.role{color:var(--muted);font-size:15px}
.co{display:inline-flex;align-items:center;gap:6px;margin-top:10px;padding:6px 12px;border-radius:99px;
  background:var(--bg);color:var(--ink);font-weight:700;font-size:13.5px}
.co svg{color:var(--muted)}
.rows{padding:18px 16px 6px;display:grid;gap:8px}
.row{display:flex;align-items:center;gap:14px;padding:12px;border-radius:16px;border:1px solid var(--line);
  text-decoration:none;color:inherit;background:#fff}
.row:active{background:#f9fafb}
.ic{width:42px;height:42px;border-radius:13px;display:grid;place-items:center;flex:none;background:var(--blue-soft);color:var(--blue)}
.rt{display:flex;flex-direction:column;min-width:0}
.rt small{color:var(--muted);font-size:12px;font-weight:600}
.rt b{font-weight:700;font-size:15.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.btns{padding:12px 16px 20px}
.save{display:flex;align-items:center;justify-content:center;gap:10px;padding:16px;border-radius:16px;color:#fff;
  text-decoration:none;font-weight:800;font-size:16.5px;background:var(--blue)}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px}
.act{display:flex;align-items:center;justify-content:center;gap:8px;padding:14px 10px;border-radius:15px;
  text-decoration:none;font-weight:700;font-size:15px;background:#fff;color:var(--ink);border:1px solid var(--line)}
.act svg{color:var(--blue)}
.act.wa svg{color:#25d366}
.grid .act:last-child:nth-child(odd){grid-column:1/-1}
.foot{text-align:center;color:var(--muted);font-size:12.5px;margin-top:18px}
.foot b{color:var(--blue)}
</style></head><body><main>
<div class="card">
  <div class="hero"><div class="brand">DIGITAL BUSINESS CARD</div></div>
  <div class="who">
    ${photoUrl ? `<img class="av" src="${html(photoUrl)}" alt="${html(c.n)}">` : `<div class="av">${html(initials)}</div>`}
    <h1>${html(c.n)}</h1>
    ${c.t ? `<div class="role">${html(c.t)}</div>` : ""}
    ${c.c ? `<div class="co">${svg(ICON.work, 15)}${html(c.c)}</div>` : ""}
  </div>
  <div class="rows">
    ${c.p ? row(`tel:${tel}`, "p", ICON.phone, "Mobile", c.p) : ""}
    ${c.e ? row(`mailto:${c.e}`, "e", ICON.mail, "Email", c.e) : ""}
    ${site ? row(site, "w", ICON.web, "Website", siteLabel) : ""}
  </div>
  <div class="btns">
    <a class="save" href="card.vcf?d=${html(d)}">${svg(ICON.save)}Save contact</a>
    ${actions.length ? `<div class="grid">${actions.join("")}</div>` : ""}
  </div>
</div>
<div class="foot">Shared with <b>NoCard</b></div>
</main></body></html>`;
}
