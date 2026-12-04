import sharp from "sharp";

const MAX_EDGE = 1600;

export class InvalidImageError extends Error {}

/** A small JPEG preview (for lists), at most `edge` px on the long side. */
export async function thumbnail(jpeg: Buffer, edge = 160): Promise<Buffer> {
  return sharp(jpeg).resize(edge, edge, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 75 }).toBuffer();
}

/** Fix EXIF rotation, shrink to MAX_EDGE on the long side, return JPEG bytes. */
export async function normalizeImage(raw: Buffer): Promise<Buffer> {
  try {
    return await sharp(raw)
      .rotate()
      .resize(MAX_EDGE, MAX_EDGE, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch {
    throw new InvalidImageError("That file isn't a readable image.");
  }
}
