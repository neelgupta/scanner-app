/**
 * System email: what the server and the admin panel's live preview share, so a sent email looks exactly like its
 * preview. Pure code only (no server imports): the admin pages import it too.
 *
 * - CATEGORIES: what a template is for. "auto" ones are sent by NoKard itself when something happens (sign-up,
 *   payment, plan ending…); "general" ones only when the admin sends them. Templates, routing rules and logs all use
 *   this one list: add new values at the end of it, and never remove one that saved records still use.
 * - VARIABLES: the {{tokens}} a template may use (anything else is refused on save), with sample values for the preview.
 * - Blocks: a template's body, built in the admin panel. One flat shape; each type uses some of the fields.
 * - renderTemplate / wrapLayout: blocks + values → the email's HTML.
 */

// ---------- Categories ----------

export type CategoryGroup = "auto" | "general";

export const CATEGORIES = [
  { value: "user_registered", label: "Welcome (new sign-up)", group: "auto", when: "When someone signs up in the app or with Google." },
  {
    value: "plan_purchased",
    label: "Plan bought",
    group: "auto",
    when: "When a plan payment goes through. Can attach the GST invoice.",
  },
  { value: "plan_given", label: "Plan given by admin", group: "auto", when: "When an admin gives a user a plan." },
  {
    value: "plan_expiring",
    label: "Plan ending soon",
    group: "auto",
    when: "On the days before a plan ends that are set in Settings → Reminders (each once per plan). Use {{days_left}} for the count.",
  },
  { value: "plan_expired", label: "Plan ended", group: "auto", when: "When a plan has ended (once per plan)." },
  { value: "free_scans_used_up", label: "Free scans used up", group: "auto", when: "Right after a user's last free scan." },
  {
    value: "password_reset",
    label: "Password reset by admin",
    group: "auto",
    when: "When an admin or staff member resets a user's password. Can include {{new_password}}.",
  },
  {
    value: "come_back",
    label: "Come back (no activity)",
    group: "auto",
    when: "When someone has not opened the app for the days set in Settings → Reminders (each once). Use {{days_away}} for the count.",
  },
  { value: "general", label: "General", group: "general", when: "Sent only when an admin sends it to chosen users." },
  { value: "announcement", label: "Announcement", group: "general", when: "Sent only when an admin sends it to chosen users." },
] as const satisfies readonly { value: string; label: string; group: CategoryGroup; when: string }[];

export type Category = (typeof CATEGORIES)[number]["value"];
export const CATEGORY_VALUES = CATEGORIES.map((c) => c.value) as [Category, ...Category[]];
export const categoryOf = (v: string) => CATEGORIES.find((c) => c.value === v);
export const categoryLabel = (v: string) => categoryOf(v)?.label ?? v;
export const isAuto = (v: string) => categoryOf(v)?.group === "auto";

// ---------- Variables ----------

export const VARIABLES = [
  { token: "name", label: "Full name", sample: "Asha Patel" },
  { token: "first_name", label: "First name", sample: "Asha" },
  { token: "username", label: "Username", sample: "asha" },
  { token: "email", label: "Email", sample: "asha@example.com" },
  { token: "phone", label: "Mobile", sample: "+91 98765 43210" },
  { token: "app_name", label: "App name", sample: "NoKard" },
  { token: "app_link", label: "App download link", sample: "https://nokard.example.com/app.apk" },
  { token: "plan_name", label: "Plan name", sample: "Pro yearly" },
  { token: "plan_expires", label: "Plan end date", sample: "10 Dec 2027" },
  { token: "days_left", label: "Days left on the plan", sample: "3" },
  { token: "days_away", label: "Days since they last used the app", sample: "3" },
  { token: "amount", label: "Amount paid", sample: "₹4,718.82" },
  { token: "invoice_no", label: "Invoice number", sample: "NC/26-27/0042" },
  { token: "scans_left", label: "Scans left", sample: "120" },
  { token: "free_scans", label: "Free scans", sample: "10" },
  { token: "new_password", label: "New password (password reset)", sample: "k7P2mQx9aLz" },
  { token: "support_email", label: "Support email", sample: "support@nokard.example.com" },
  { token: "today", label: "Today's date", sample: "10 Dec 2026" },
] as const;

export type Token = (typeof VARIABLES)[number]["token"];
export type Values = Partial<Record<string, string>>;
export const SAMPLE_VALUES: Values = Object.fromEntries(VARIABLES.map((v) => [v.token, v.sample]));
const KNOWN = new Set<string>(VARIABLES.map((v) => v.token));

const TOKEN = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

/** The {{tokens}} in these texts that aren't on the list (each once). */
export function unknownTokens(texts: (string | null | undefined)[]): string[] {
  const bad = new Set<string>();
  for (const t of texts) for (const m of (t ?? "").matchAll(TOKEN)) if (!KNOWN.has(m[1].toLowerCase())) bad.add(m[1]);
  return [...bad];
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * Fills in {{tokens}}. html: values are escaped (they come from users). A token without a value (or not on the list)
 * becomes "", so a recipient never sees {{…}}. values null: leaves the text as it is (the stored body).
 */
export function fill(text: string, values: Values | null, html: boolean): string {
  if (!values) return text;
  return text.replace(TOKEN, (_, key: string) => {
    const v = (values[key.toLowerCase()] ?? "").trim();
    return html ? escapeHtml(v) : v;
  });
}

/** Removes paragraphs (and list items) whose tokens are all empty, label text and all: no "Organization: ." lines. */
export function dropEmptyParagraphs(html: string, values: Values): string {
  return html.replace(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi, (whole, _tag, inner: string) => {
    const tokens = [...inner.matchAll(TOKEN)].map((m) => m[1].toLowerCase());
    if (!tokens.length) return whole;
    return tokens.every((t) => !(values[t] ?? "").trim()) ? "" : whole;
  });
}

// ---------- Blocks ----------

export const BLOCK_TYPES = ["text", "image", "buttonGroup", "customButton", "divider", "spacer"] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

export const BLOCK_LABELS: Record<BlockType, string> = {
  text: "Text",
  image: "Image",
  buttonGroup: "Two buttons",
  customButton: "Button",
  divider: "Divider",
  spacer: "Space",
};

export type MailButton = {
  label: string;
  /** May contain variables, e.g. {{app_link}}. */
  url: string;
  style: "primary" | "secondary" | "outline";
  bgColor?: string | null;
  radius?: number;
  paddingY?: number;
  paddingX?: number;
  fontSize?: number;
};

/** One flat shape: a new block type needs no change to what's stored. */
export type Block = {
  id: string;
  type: BlockType;
  order: number;
  /** text: rich HTML from the editor, may contain variables. */
  content?: string;
  /** image: the NoKard logo, or an uploaded picture (customImage is its id). */
  imageSource?: "brand" | "custom";
  customImage?: string | null;
  align?: "left" | "center" | "right";
  /** image: width in % of the email's column. */
  width?: number;
  /** buttonGroup: two buttons, side by side or one above the other. */
  buttons?: MailButton[];
  layout?: "horizontal" | "vertical";
  /** customButton. */
  button?: MailButton;
  fullWidth?: boolean;
  /** spacer: height in px. */
  height?: number;
};

export const newButton = (label = "Open NoKard", url = "{{app_link}}"): MailButton => ({
  label,
  url,
  style: "primary",
  radius: 8,
  paddingY: 12,
  paddingX: 22,
  fontSize: 15,
});

export function newBlock(type: BlockType, order: number): Block {
  const id = Math.random().toString(36).slice(2, 10);
  switch (type) {
    case "text":
      return { id, type, order, content: "<p>Hi {{first_name}},</p><p></p>" };
    case "image":
      return { id, type, order, imageSource: "brand", customImage: null, align: "center", width: 20 };
    case "buttonGroup":
      return { id, type, order, layout: "horizontal", align: "center", buttons: [newButton(), { ...newButton("Contact us", "mailto:{{support_email}}"), style: "outline" }] };
    case "customButton":
      return { id, type, order, align: "center", fullWidth: false, button: newButton() };
    case "divider":
      return { id, type, order };
    case "spacer":
      return { id, type, order, height: 24 };
  }
}

const BLUE = "#3459e6";
const clampNum = (n: unknown, lo: number, hi: number, dflt: number) => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : dflt;
};
const safeColor = (c: string | null | undefined) => (c && /^#[0-9a-f]{3,8}$/i.test(c) ? c : null);
/** Only web, mail and phone links; anything else (javascript: …) becomes "#". */
export const safeUrl = (u: string) => (/^(https?:|mailto:|tel:)/i.test(u.trim()) ? u.trim() : "#");

type RenderOpts = {
  /** null: keep the {{tokens}} (the stored body). */
  values: Values | null;
  /** Where an image block's picture is: the logo, or an uploaded image by its id. Null hides the block. */
  imageUrl: (b: Block) => string | null;
};

function buttonHtml(b: MailButton, values: Values | null, fullWidth: boolean): string {
  const bg = safeColor(b.bgColor) ?? BLUE;
  const radius = clampNum(b.radius, 0, 40, 8);
  const py = clampNum(b.paddingY, 4, 40, 12);
  const px = clampNum(b.paddingX, 4, 80, 22);
  const fs = clampNum(b.fontSize, 10, 28, 15);
  const filled = b.style === "primary";
  const color = filled ? "#ffffff" : bg;
  const background = b.style === "primary" ? bg : b.style === "secondary" ? "#eef1fb" : "transparent";
  const border = b.style === "outline" ? `2px solid ${bg}` : `2px solid ${b.style === "secondary" ? "#eef1fb" : bg}`;
  const url = values ? safeUrl(fill(b.url, values, false)) : b.url;
  const label = fill(b.label, values, true);
  const width = fullWidth ? "display:block;text-align:center;" : "display:inline-block;";
  return (
    `<a href="${escapeHtml(url)}" target="_blank" style="${width}background:${background};color:${color};border:${border};` +
    `border-radius:${radius}px;padding:${py}px ${px}px;font-family:Arial,Helvetica,sans-serif;font-size:${fs}px;` +
    `font-weight:bold;line-height:1.2;text-decoration:none">${label}</a>`
  );
}

/** Adds email-safe spacing to the editor's paragraphs and lists. */
const styleText = (html: string) =>
  html
    .replace(/<p(\s[^>]*)?>/gi, (m, attrs = "") => (/style=/i.test(attrs) ? m : `<p${attrs} style="margin:0 0 12px">`))
    .replace(/<(ul|ol)(\s[^>]*)?>/gi, (m, tag, attrs = "") => (/style=/i.test(attrs) ? m : `<${tag}${attrs} style="margin:0 0 12px;padding-left:22px">`))
    .replace(/<a\s(?![^>]*style=)/gi, `<a style="color:${BLUE}" `);

/** The blocks as email HTML (tables, so Outlook lays them out too). */
export function renderBlocks(blocks: Block[], opts: RenderOpts): string {
  const { values } = opts;
  return [...blocks]
    .sort((a, b) => a.order - b.order)
    .map((b) => {
      const align = b.align === "left" || b.align === "right" ? b.align : "center";
      switch (b.type) {
        case "text": {
          let html = b.content ?? "";
          if (values) html = dropEmptyParagraphs(html, values);
          html = fill(html, values, true);
          return html.replace(/<[^>]+>|&nbsp;|\s/g, "") ? `<div style="margin:0 0 4px">${styleText(html)}</div>` : "";
        }
        case "image": {
          const src = opts.imageUrl(b);
          if (!src) return "";
          const w = clampNum(b.width, 5, 100, 100);
          return (
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="${align}" style="padding:4px 0 16px">` +
            `<img src="${escapeHtml(src)}" alt="" width="${Math.round(5.36 * w)}" style="display:block;width:${w}%;max-width:100%;height:auto;border:0"></td></tr></table>`
          );
        }
        case "customButton": {
          if (!b.button) return "";
          return (
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="${align}" style="padding:6px 0 18px">` +
            `${buttonHtml(b.button, values, !!b.fullWidth)}</td></tr></table>`
          );
        }
        case "buttonGroup": {
          const btns = (b.buttons ?? []).slice(0, 2);
          if (!btns.length) return "";
          if (b.layout === "vertical")
            return (
              `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">` +
              btns.map((x) => `<tr><td align="${align}" style="padding:0 0 10px">${buttonHtml(x, values, false)}</td></tr>`).join("") +
              `</table><div style="height:8px;line-height:8px">&nbsp;</div>`
            );
          return (
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="${align}" style="padding:6px 0 18px">` +
            `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>` +
            btns.map((x, i) => `<td style="padding:0 ${i < btns.length - 1 ? 10 : 0}px 0 0">${buttonHtml(x, values, false)}</td>`).join("") +
            `</tr></table></td></tr></table>`
          );
        }
        case "divider":
          return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:8px 0 20px"><div style="border-top:1px solid #e3e6ee;height:1px;line-height:1px">&nbsp;</div></td></tr></table>`;
        case "spacer": {
          const h = clampNum(b.height, 4, 120, 24);
          return `<div style="height:${h}px;line-height:${h}px">&nbsp;</div>`;
        }
        default:
          return "";
      }
    })
    .join("\n");
}

/** What a template needs to be rendered. */
export type Renderable = { subject: string; body: string; blocks: Block[]; footer: string | null };

/**
 * The email for one recipient: subject and body HTML (with the footer), not yet in the layout (see wrapLayout).
 * With blocks, the body is built fresh from them (so it matches the preview); without, the stored body is filled in.
 */
export function renderTemplate(t: Renderable, values: Values, imageUrl: RenderOpts["imageUrl"]): { subject: string; html: string } {
  const body = t.blocks.length ? renderBlocks(t.blocks, { values, imageUrl }) : fill(dropEmptyParagraphs(t.body, values), values, true);
  const footer = t.footer?.trim() ? fill(dropEmptyParagraphs(t.footer, values), values, true) : "";
  return {
    subject: fill(t.subject, values, false).replace(/[\r\n]+/g, " ").trim(),
    html: footer ? `${body}\n<!--footer-->${footer}` : body,
  };
}

/**
 * The email's frame: a centred 600 px white column on light grey, Arial 15 px. A footer (after <!--footer-->) goes
 * under the column in small grey text. HTML that already has its own <html> or <body> is left as it is.
 */
export function wrapLayout(html: string): string {
  if (/<html[\s>]|<body[\s>]/i.test(html)) return html;
  const [body, footer = ""] = html.split("<!--footer-->");
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f3f4f6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f4f6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:10px">
<tr><td style="padding:28px 32px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1f2937">
${body}
</td></tr></table>${
    footer.trim()
      ? `
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px"><tr><td style="padding:14px 32px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#6b7280">
${footer}
</td></tr></table>`
      : ""
  }
</td></tr></table>
</body></html>`;
}

/** A plain-text version of the HTML (for mail apps that don't show HTML). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => {
      const l = label.replace(/<[^>]+>/g, "").trim();
      return href.startsWith("#") ? l : `${l} (${href.replace(/&amp;/g, "&")})`;
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h\d|table)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------- Routing timing ----------

export const TIMING_MODES = ["immediate", "delay_after_event", "fixed_time_of_day", "relative_to_date"] as const;
export type Timing =
  | { mode: "immediate" }
  | { mode: "delay_after_event"; delayMinutes: number }
  | { mode: "fixed_time_of_day"; sendHour: number; sendMinute: number; tz: string }
  | { mode: "relative_to_date"; offsetDays: number; direction: "before" | "after" };

export const TIMING_LABELS: Record<Timing["mode"], string> = {
  immediate: "Right away",
  delay_after_event: "A while after it happens",
  fixed_time_of_day: "At a time of day",
  relative_to_date: "Days before or after a date",
};

const pad = (n: number) => String(n).padStart(2, "0");

export function timingSummary(t: Timing): string {
  switch (t.mode) {
    case "immediate":
      return "Right away";
    case "delay_after_event": {
      const m = t.delayMinutes;
      const text = m % 1440 === 0 ? `${m / 1440} day${m === 1440 ? "" : "s"}` : m % 60 === 0 ? `${m / 60} h` : `${m} min`;
      return `${text} after it happens`;
    }
    case "fixed_time_of_day":
      return `Next ${pad(t.sendHour)}:${pad(t.sendMinute)} (${t.tz})`;
    case "relative_to_date":
      return `${t.offsetDays} day${t.offsetDays === 1 ? "" : "s"} ${t.direction} the date (plan end)`;
  }
}
