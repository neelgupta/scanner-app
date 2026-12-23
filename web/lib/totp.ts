/**
 * Two-step login codes (TOTP, RFC 6238): 6 digits, a new one every 30 seconds, as Google Authenticator, Microsoft
 * Authenticator and Authy make them.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_MS = 30_000;

/** A new secret, in the base32 form authenticator apps take. */
export function newTotpSecret(): string {
  return [...randomBytes(32)].map((b) => ALPHABET[b % 32]).join("");
}

function base32Decode(text: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const c of text) {
    value = ((value << 5) | ALPHABET.indexOf(c)) & 0xffff;
    bits += 5;
    if (bits >= 8) out.push((value >>> (bits -= 8)) & 255);
  }
  return Buffer.from(out);
}

function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = h[h.length - 1] & 15;
  return String((h.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** The time step the code belongs to (now, or one either side for a phone clock that's a little off); else null. */
export function totpStep(secret: string, code: string, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / STEP_MS);
  for (const step of [current, current - 1, current + 1])
    if (timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code))) return step;
  return null;
}

/** What the QR code holds. */
export const otpauthUrl = (secret: string, account: string) =>
  `otpauth://totp/${encodeURIComponent(`NoKard:${account}`)}?secret=${secret}&issuer=NoKard`;

/** One-time codes for when the phone isn't at hand, like "k7mq-4vtp-x9". */
export function newBackupCodes(count = 8): string[] {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  return Array.from({ length: count }, () => {
    const c = [...randomBytes(10)].map((b) => chars[b % chars.length]).join("");
    return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
  });
}

/** Backup codes are stored only as hashes. Dashes, spaces and capitals don't matter. */
export const hashBackupCode = (code: string) => createHash("sha256").update(code.toLowerCase().replace(/[^a-z0-9]/g, "")).digest("hex");
