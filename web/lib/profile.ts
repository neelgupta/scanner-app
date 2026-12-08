/**
 * Account details shared by sign-up (app) and the admin panel's Add user / Edit details:
 * username, full name, email, mobile number and an optional profile photo.
 *
 * Photos are sent as a data URL ("data:image/jpeg;base64,…"), turned into a 256×256 JPEG here and kept in
 * user_photos. They're shown through signed links (/avatar/<username>?v=…&sig=…), so an <img> or the app can load
 * them without a login header. The link changes when the photo does.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { normalizePhone, validUsername } from "./users";

export const PHOTO_SIZE = 256;
/** Upload limit for a photo, before it's shrunk (the app and admin panel already shrink it). */
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

/** The fields, with the messages the app and admin panel show. */
export const ProfileFields = {
  username: z
    .string()
    .trim()
    .toLowerCase()
    .refine(validUsername, "Username: 2–64 characters, letters, numbers and . _ @ - (no spaces)."),
  name: z.string().trim().min(2, "Enter the full name.").max(100, "Full name is too long."),
  email: z.string().trim().toLowerCase().max(100, "Email is too long.").pipe(z.email("Enter a valid email address.")),
  phone: z
    .string()
    .trim()
    .transform((v, ctx) => {
      const p = normalizePhone(v);
      if (!p) ctx.addIssue({ code: "custom", message: "Enter a valid mobile number (10 digits, or with the country code)." });
      return p ?? "";
    }),
  password: z.string().min(8, "The password must be at least 8 characters.").max(200),
  /** A data URL, or null to remove the photo. */
  photo: z.string().max(Math.ceil((MAX_PHOTO_BYTES * 4) / 3) + 100).nullable(),
};

/** The first problem as one message, e.g. "Enter a valid email address." */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Check the details.";
}

/** A data URL (or plain base64) from the app or admin panel → a 256×256 JPEG, or a 400 message. */
export async function toAvatar(dataUrl: string): Promise<Buffer> {
  const base64 = dataUrl.replace(/^data:image\/[a-z+.-]+;base64,/i, "");
  const raw = Buffer.from(base64, "base64");
  if (!raw.length || raw.length > MAX_PHOTO_BYTES) throw new Error("The photo is too large (3 MB at most).");
  try {
    return await sharp(raw)
      .rotate()
      .resize(PHOTO_SIZE, PHOTO_SIZE, { fit: "cover", position: "attention" })
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch {
    throw new Error("That file isn't a photo we can read. Use a JPG or PNG.");
  }
}

const sign = (username: string, v: number, secret: string) =>
  createHmac("sha256", secret).update(`avatar:${username}:${v}`).digest("base64url");

/** The photo's link; `v` is when it last changed (so a new photo gets a new link and isn't cached). */
export function avatarUrl(origin: string, username: string, v: number, secret: string): string {
  return `${origin}/avatar/${encodeURIComponent(username)}?v=${v}&sig=${sign(username, v, secret)}`;
}

export function verifyAvatar(username: string, v: string | null, sig: string | null, secret: string): boolean {
  const n = Number(v);
  if (!secret || !Number.isFinite(n) || !sig) return false;
  const expected = Buffer.from(sign(username, n, secret));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
