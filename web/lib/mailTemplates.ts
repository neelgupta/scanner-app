/**
 * System email templates (admin panel → Email → Templates): a subject and a body of blocks, by category
 * (lib/mailShared.ts). Drafts never send; for an automatic category the newest published template is used.
 */
import { z } from "zod";
import { type Db, iso } from "./db";
import { isUuid } from "./mailAccounts";
import {
  BLOCK_TYPES,
  type Block,
  CATEGORY_VALUES,
  type Category,
  type Values,
  renderBlocks,
  renderTemplate,
  unknownTokens,
} from "./mailShared";

export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_TOTAL_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

export type MailTemplate = {
  id: string;
  name: string;
  category: Category;
  subject: string;
  body: string;
  blocks: Block[];
  replyTo: string | null;
  defaultCc: string | null;
  defaultBcc: string | null;
  footer: string | null;
  /** plan_purchased: the payment's GST invoice PDF goes with the email. */
  attachInvoice: boolean;
  published: boolean;
  files: { id: string; filename: string; mime: string; size: number }[];
  createdBy: string | null;
  created: string;
  updated: string;
};

// ---------- Input ----------

const hex = z.string().regex(/^#[0-9a-fA-F]{3,8}$/);
const ButtonIn = z.object({
  label: z.string().trim().max(80),
  url: z.string().trim().max(500),
  style: z.enum(["primary", "secondary", "outline"]),
  bgColor: hex.nullish(),
  radius: z.number().int().min(0).max(40).optional(),
  paddingY: z.number().int().min(4).max(40).optional(),
  paddingX: z.number().int().min(4).max(80).optional(),
  fontSize: z.number().int().min(10).max(28).optional(),
});
const BlockIn = z.object({
  id: z.string().min(1).max(40),
  type: z.enum(BLOCK_TYPES),
  order: z.number().int(),
  content: z.string().max(50_000).optional(),
  imageSource: z.enum(["brand", "custom"]).optional(),
  customImage: z.string().regex(/^[0-9a-f-]{36}$/i).nullish(),
  align: z.enum(["left", "center", "right"]).optional(),
  width: z.number().int().min(5).max(100).optional(),
  buttons: z.array(ButtonIn).max(2).optional(),
  layout: z.enum(["horizontal", "vertical"]).optional(),
  button: ButtonIn.optional(),
  fullWidth: z.boolean().optional(),
  height: z.number().int().min(4).max(120).optional(),
});

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
/** "a@x.com, b@y.com" → the same, tidied; throws on a bad address. Empty → null. */
export function addressList(s: string | null | undefined, field: string): string | null {
  const list = (s ?? "")
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const bad = list.find((x) => !EMAIL.test(x));
  if (bad) throw new Error(`${field}: "${bad}" isn't an email address.`);
  return list.length ? list.join(", ") : null;
}

export const TemplateIn = z.object({
  name: z.string().trim().min(1, "Give the template a name.").max(150),
  category: z.enum(CATEGORY_VALUES),
  subject: z.string().trim().min(1, "Enter a subject.").max(300),
  body: z.string().max(200_000).optional(),
  blocks: z.array(BlockIn).max(60).default([]),
  replyTo: z.string().trim().max(500).nullish(),
  defaultCc: z.string().trim().max(1000).nullish(),
  defaultBcc: z.string().trim().max(1000).nullish(),
  footer: z.string().max(20_000).nullish(),
});
export type TemplateInput = z.infer<typeof TemplateIn>;

/**
 * Removes what has no place in an email and could run code in the preview: scripts, frames, event handlers and
 * javascript: links. (Only admins write templates; this keeps a pasted snippet from doing harm.)
 */
export function sanitizeHtml(html: string): string {
  return html
    // Elements with content: the whole element. Then any of these tags left over (void ones, or unclosed).
    .replace(/<(script|style|iframe|object|form)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<\/?(script|style|iframe|object|embed|form|meta|link|base)\b[^>]*>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*("|')\s*(javascript|vbscript|data):[^"']*\2/gi, '$1="#"');
}

/**
 * Checks and tidies a template: known tokens only (a 400 naming the unknown ones), addresses valid, HTML cleaned,
 * and the body built from the blocks. Returns the values to store, or throws an Error with the message to show.
 */
export function prepareTemplate(t: TemplateInput): Omit<MailTemplate, "id" | "published" | "files" | "createdBy" | "created" | "updated" | "attachInvoice"> {
  const blocks: Block[] = t.blocks.map((b, i) => ({ ...b, order: i, content: b.content === undefined ? undefined : sanitizeHtml(b.content) }));
  const footer = t.footer?.trim() ? sanitizeHtml(t.footer) : null;
  const texts = [
    t.subject,
    t.body,
    footer,
    ...blocks.flatMap((b) => [b.content, b.button?.label, b.button?.url, ...(b.buttons ?? []).flatMap((x) => [x.label, x.url])]),
  ];
  const bad = unknownTokens(texts);
  if (bad.length) throw new Error(`Unknown variable${bad.length > 1 ? "s" : ""}: ${bad.map((b) => `{{${b}}}`).join(", ")}. Pick one from the Variables list.`);
  const body = blocks.length
    ? renderBlocks(blocks, { values: null, imageUrl: (b) => (b.imageSource === "custom" ? (b.customImage ? `/mail-image/${b.customImage}` : null) : "/mail-image/brand") })
    : sanitizeHtml(t.body ?? "");
  if (!body.replace(/<[^>]+>|&nbsp;|\s/g, "")) throw new Error("The email is empty. Add a text block.");
  return {
    name: t.name,
    category: t.category,
    subject: t.subject,
    body,
    blocks,
    replyTo: addressList(t.replyTo, "Reply-to"),
    defaultCc: addressList(t.defaultCc, "CC"),
    defaultBcc: addressList(t.defaultBcc, "BCC"),
    footer,
  };
}

// ---------- Store ----------

const COLS = "id, name, category, subject, body, blocks, reply_to, default_cc, default_bcc, footer, attach_invoice, published, created_by, created, updated";

function toTemplate(r: Record<string, any>, files: MailTemplate["files"]): MailTemplate {
  return {
    id: r.id,
    name: r.name,
    category: r.category,
    subject: r.subject,
    body: r.body,
    blocks: r.blocks ?? [],
    replyTo: r.reply_to ?? null,
    defaultCc: r.default_cc ?? null,
    defaultBcc: r.default_bcc ?? null,
    footer: r.footer ?? null,
    attachInvoice: !!r.attach_invoice,
    published: !!r.published,
    files,
    createdBy: r.created_by ?? null,
    created: iso(r.created),
    updated: iso(r.updated),
  };
}

export class MailTemplateStore {
  constructor(private readonly db: Db) {}

  private async withFiles(rows: Record<string, any>[]): Promise<MailTemplate[]> {
    if (!rows.length) return [];
    const files = await this.db.query(
      "select id, template_id, filename, mime, size from mail_template_files where template_id = any($1) order by created",
      [rows.map((r) => r.id)],
    );
    return rows.map((r) =>
      toTemplate(
        r,
        files.filter((f) => f.template_id === r.id).map((f) => ({ id: f.id, filename: f.filename, mime: f.mime, size: f.size })),
      ),
    );
  }

  /** Published and drafts ("custom"), optionally only some categories. */
  async list(categories?: string[]): Promise<{ published: MailTemplate[]; custom: MailTemplate[] }> {
    const rows = await this.db.query(
      `select ${COLS} from mail_templates where ($1::text[] is null or category = any($1)) order by updated desc`,
      [categories?.length ? categories : null],
    );
    const all = await this.withFiles(rows);
    return { published: all.filter((t) => t.published), custom: all.filter((t) => !t.published) };
  }

  async get(id: string): Promise<MailTemplate | undefined> {
    if (!isUuid(id)) return undefined;
    return (await this.withFiles(await this.db.query(`select ${COLS} from mail_templates where id = $1`, [id])))[0];
  }

  /** New templates start as drafts. */
  async create(t: ReturnType<typeof prepareTemplate>, by: string): Promise<MailTemplate> {
    const [r] = await this.db.query(
      `insert into mail_templates (name, category, subject, body, blocks, reply_to, default_cc, default_bcc, footer, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning ${COLS}`,
      [t.name, t.category, t.subject, t.body, JSON.stringify(t.blocks), t.replyTo, t.defaultCc, t.defaultBcc, t.footer, by],
    );
    await this.claimImages(r.id, t.blocks);
    return toTemplate(r, []);
  }

  async update(id: string, t: ReturnType<typeof prepareTemplate>): Promise<MailTemplate | undefined> {
    if (!isUuid(id)) return undefined;
    const rows = await this.db.query(
      `update mail_templates set name = $2, category = $3, subject = $4, body = $5, blocks = $6, reply_to = $7, default_cc = $8,
         default_bcc = $9, footer = $10, updated = now() where id = $1 returning id`,
      [id, t.name, t.category, t.subject, t.body, JSON.stringify(t.blocks), t.replyTo, t.defaultCc, t.defaultBcc, t.footer],
    );
    if (!rows.length) return undefined;
    await this.claimImages(id, t.blocks);
    return this.get(id);
  }

  async delete(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    return (await this.db.query("delete from mail_templates where id = $1 returning id", [id])).length > 0;
  }

  async setPublished(id: string, published: boolean): Promise<boolean> {
    if (!isUuid(id)) return false;
    return (await this.db.query("update mail_templates set published = $2, updated = now() where id = $1 returning id", [id, published])).length > 0;
  }

  async setFileSettings(id: string, s: { attachInvoice: boolean }): Promise<boolean> {
    if (!isUuid(id)) return false;
    return (await this.db.query("update mail_templates set attach_invoice = $2, updated = now() where id = $1 returning id", [id, s.attachInvoice]))
      .length > 0;
  }

  /** For an automatic email: the newest published template of the category, or undefined (nothing is sent). */
  async publishedFor(category: Category): Promise<MailTemplate | undefined> {
    const rows = await this.db.query(`select ${COLS} from mail_templates where category = $1 and published order by updated desc limit 1`, [category]);
    return (await this.withFiles(rows))[0];
  }

  // ---------- Fixed files ----------

  async addFile(templateId: string, f: { filename: string; mime: string; data: Buffer }) {
    const [r] = await this.db.query(
      "insert into mail_template_files (template_id, filename, mime, size, data) values ($1, $2, $3, $4, $5) returning id, filename, mime, size",
      [templateId, f.filename, f.mime, f.data.length, f.data],
    );
    await this.db.query("update mail_templates set updated = now() where id = $1", [templateId]);
    return r as MailTemplate["files"][number];
  }

  async removeFile(templateId: string, fileId: string): Promise<boolean> {
    if (!isUuid(templateId) || !isUuid(fileId)) return false;
    return (await this.db.query("delete from mail_template_files where id = $1 and template_id = $2 returning id", [fileId, templateId])).length > 0;
  }

  async fileData(templateId: string): Promise<{ filename: string; contentType: string; content: Buffer }[]> {
    const rows = await this.db.query("select filename, mime, data from mail_template_files where template_id = $1 order by created", [templateId]);
    return rows.map((r) => ({ filename: r.filename, contentType: r.mime, content: Buffer.from(r.data) }));
  }

  // ---------- Images (for image blocks) ----------

  async addImage(templateId: string | null, mime: string, data: Buffer): Promise<string> {
    const [r] = await this.db.query("insert into mail_images (template_id, mime, data) values ($1, $2, $3) returning id", [templateId, mime, data]);
    return r.id;
  }

  /** Images uploaded before the template was first saved belong to it once it is. */
  private async claimImages(templateId: string, blocks: Block[]) {
    const ids = blocks.map((b) => b.customImage).filter((x): x is string => !!x && isUuid(x));
    if (ids.length) await this.db.query("update mail_images set template_id = $1 where id = any($2) and template_id is null", [templateId, ids]);
  }

  async image(id: string): Promise<{ mime: string; data: Buffer } | undefined> {
    if (!isUuid(id)) return undefined;
    const [r] = await this.db.query("select mime, data from mail_images where id = $1", [id]);
    return r ? { mime: r.mime, data: Buffer.from(r.data) } : undefined;
  }
}

/**
 * Image URLs are built when the email is made (from the image's id and this server's address now), so an email
 * never points at an address the server had when the picture was uploaded.
 */
export const imageUrlFor = (origin: string) => (b: Block) =>
  b.imageSource === "custom" ? (b.customImage ? `${origin}/mail-image/${b.customImage}` : null) : `${origin}/mail-image/brand`;

/** The template for one recipient: subject and body HTML (not yet in the layout). */
export function renderFor(t: MailTemplate, values: Values, origin: string) {
  return renderTemplate(t, values, imageUrlFor(origin));
}
