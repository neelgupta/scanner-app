/** The public page of an event's visitor form (app/e/[id]): plain HTML, so it works in any phone browser. */
import type { FormField } from "./events";

const html = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

export const MAX_ANSWER = { short: 200, long: 2000, phone: 30, email: 100, website: 200, number: 30 } as const;

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${html(title)}</title>
<style>
*{box-sizing:border-box}
body{margin:0;font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0e0e10;background:#fffcf7;
  min-height:100vh}
main{max-width:440px;margin:0 auto;padding:28px 24px}
h1{margin:0 0 4px;font-size:28px;line-height:1.2;overflow-wrap:anywhere}
p{margin:0 0 20px;color:#6b6975}
label{display:block;margin-bottom:14px}
label span{display:block;margin:0 0 6px 6px;font-size:13px;font-weight:600}
input,textarea{width:100%;padding:15px 18px;border:1px solid #f2e6eb;border-radius:28px;background:#fff6e9;
  font:inherit;font-size:16px;color:inherit}
textarea{border-radius:18px;min-height:110px;resize:vertical}
input:focus,textarea:focus{outline:2px solid #7c5cff;outline-offset:-1px}
button{width:100%;margin-top:14px;padding:17px;border:0;border-radius:99px;background:#c6ff3d;color:#0e0e10;
  font:inherit;font-size:16px;font-weight:700}
.err{padding:12px 14px;margin-bottom:16px;border-radius:12px;background:#fde8e8;color:#991b1b;font-weight:600}
.trap{position:absolute;left:-9999px}
footer{margin-top:24px;text-align:center;font-size:12.5px;color:#6b6975}
</style></head><body><main>${body}<footer>Powered by <b>NoKard</b></footer></main></body></html>`;
}

export function formPage(event: string, owner: string, fields: FormField[], values: string[] = [], error?: string): string {
  const inputs = fields
    .map((f, i) => {
      const attrs = `name="f${i}" maxlength="${MAX_ANSWER[f.type]}"${f.required ? " required" : ""}`;
      const value = html(values[i] ?? "");
      const type = { short: "text", phone: "tel", email: "email", website: "text", number: "text", long: "text" }[f.type];
      const mode = { website: ' inputmode="url"', number: ' inputmode="decimal"' }[f.type as "website" | "number"] ?? "";
      const control =
        f.type === "long" ? `<textarea ${attrs}>${value}</textarea>` : `<input type="${type}"${mode} ${attrs} value="${value}">`;
      return `<label><span>${html(f.label)}${f.required ? " *" : ""}</span>${control}</label>`;
    })
    .join("");
  return page(
    event,
    `<h1>${html(event)}</h1><p>Share your details with ${html(owner)}</p>
${error ? `<div class="err">${html(error)}</div>` : ""}
<form method="post">${inputs}
<input class="trap" name="company_site" tabindex="-1" autocomplete="off" aria-hidden="true">
<button type="submit">Send details</button></form>`,
  );
}

export function messagePage(title: string, text: string): string {
  return page(title, `<h1>${html(title)}</h1><p>${html(text)}</p>`);
}
