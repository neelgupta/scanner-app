import { z } from "zod";
import sharp from "sharp";
import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";
import { MAX_IMAGE_BYTES } from "@/lib/mailTemplates";

type Ctx = { params: Promise<{ id: string }> };

const ImageIn = z.object({ data: z.string().min(1) });

/**
 * Uploads the picture for an image block (id "new": a template not saved yet; it's linked on its first save).
 * Kept as PNG/JPEG no wider than 1200 px. Returns its id, which the block stores.
 */
export const PUT = route(async (req, ctx: Ctx) => {
  await requirePerm(req, "email", "edit", { allUsers: true });
  const { id } = await ctx.params;
  const templateId = id === "new" ? null : ((await deps.mailTemplates.get(id))?.id ?? null);
  if (id !== "new" && !templateId) throw new HttpError(404, "No such template.");
  const parsed = ImageIn.safeParse(await readJson(req, Math.ceil(MAX_IMAGE_BYTES * 1.4) + 4096));
  if (!parsed.success) throw new HttpError(400, "Choose a picture.");
  const raw = Buffer.from(parsed.data.data, "base64");
  if (raw.length > MAX_IMAGE_BYTES) throw new HttpError(413, `Pictures can be up to ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`);
  let out: Buffer;
  let mime: string;
  try {
    const img = sharp(raw, { animated: false }).rotate().resize({ width: 1200, withoutEnlargement: true });
    const meta = await sharp(raw).metadata();
    if (meta.hasAlpha) {
      out = await img.png().toBuffer();
      mime = "image/png";
    } else {
      out = await img.jpeg({ quality: 85 }).toBuffer();
      mime = "image/jpeg";
    }
  } catch {
    throw new HttpError(400, "That file isn't a picture (use PNG or JPEG).");
  }
  return json({ imageId: await deps.mailTemplates.addImage(templateId, mime, out) }, 201);
});
