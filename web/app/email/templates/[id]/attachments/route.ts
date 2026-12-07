import { z } from "zod";
import { MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES, MAX_TOTAL_ATTACHMENT_BYTES } from "@/lib/email";
import { HttpError, deps, json, readJson, requireUser, route } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

const FileIn = z.object({
  filename: z.string().trim().min(1).max(150),
  mime: z.string().max(120).default("application/octet-stream"),
  /** The file, base64. */
  data: z.string().min(1),
});

/** Adds a file that goes with every email of this template. */
export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const t = /^[0-9a-f-]{36}$/i.test(id) ? await deps.email.template(user.id, id) : undefined;
  if (!t) throw new HttpError(404, "No such template.");
  const parsed = FileIn.safeParse(await readJson(req, Math.ceil(MAX_ATTACHMENT_BYTES * 1.4) + 4096));
  if (!parsed.success) throw new HttpError(400, "Choose a file to attach.");
  const data = Buffer.from(parsed.data.data, "base64");
  if (!data.length) throw new HttpError(400, "That file is empty.");
  if (data.length > MAX_ATTACHMENT_BYTES) throw new HttpError(413, `Each file can be up to ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB.`);
  if (t.attachments.length >= MAX_ATTACHMENTS) throw new HttpError(400, `Up to ${MAX_ATTACHMENTS} files per template.`);
  if (t.attachments.reduce((n, a) => n + a.size, 0) + data.length > MAX_TOTAL_ATTACHMENT_BYTES)
    throw new HttpError(413, `A template's files can be up to ${MAX_TOTAL_ATTACHMENT_BYTES / 1024 / 1024} MB together.`);
  const mime = /^[\w.+-]+\/[\w.+-]+$/.test(parsed.data.mime) ? parsed.data.mime : "application/octet-stream";
  return json({ attachment: await deps.email.addAttachment(t.id, { filename: parsed.data.filename, mime, data }) }, 201);
});
