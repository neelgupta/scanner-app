import { z } from "zod";
import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";
import { MAX_FILES, MAX_FILE_BYTES, MAX_TOTAL_FILE_BYTES } from "@/lib/mailTemplates";

type Ctx = { params: Promise<{ id: string }> };

const FileIn = z.object({
  filename: z.string().trim().min(1).max(150),
  mime: z.string().max(120).default("application/octet-stream"),
  /** The file, base64. */
  data: z.string().min(1),
});

/** Adds a fixed file: it goes with every email of this template. */
export const POST = route(async (req, ctx: Ctx) => {
  await requirePerm(req, "email", "edit", { allUsers: true });
  const t = await deps.mailTemplates.get((await ctx.params).id);
  if (!t) throw new HttpError(404, "No such template.");
  const parsed = FileIn.safeParse(await readJson(req, Math.ceil(MAX_FILE_BYTES * 1.4) + 4096));
  if (!parsed.success) throw new HttpError(400, "Choose a file to attach.");
  const data = Buffer.from(parsed.data.data, "base64");
  if (!data.length) throw new HttpError(400, "That file is empty.");
  if (data.length > MAX_FILE_BYTES) throw new HttpError(413, `Each file can be up to ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  if (t.files.length >= MAX_FILES) throw new HttpError(400, `Up to ${MAX_FILES} files per template.`);
  if (t.files.reduce((n, f) => n + f.size, 0) + data.length > MAX_TOTAL_FILE_BYTES)
    throw new HttpError(413, `A template's files can be up to ${MAX_TOTAL_FILE_BYTES / 1024 / 1024} MB together.`);
  const mime = /^[\w.+-]+\/[\w.+-]+$/.test(parsed.data.mime) ? parsed.data.mime : "application/octet-stream";
  return json({ file: await deps.mailTemplates.addFile(t.id, { filename: parsed.data.filename.replace(/[\r\n"]/g, ""), mime, data }) }, 201);
});
