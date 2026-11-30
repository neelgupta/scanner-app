/**
 * Login sessions: a signed token "<base64url payload>.<base64url HMAC-SHA256>".
 * The payload holds the username and expiry; the server checks the signature and that the user still exists.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_DAYS = 30;

type Payload = { u: string; exp: number };

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const sign = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest();

export function createSession(username: string, secret: string, now = Date.now()): string {
  const payload: Payload = { u: username, exp: Math.floor(now / 1000) + SESSION_DAYS * 86400 };
  const body = b64url(JSON.stringify(payload));
  return `${body}.${b64url(sign(body, secret))}`;
}

/** Returns the username, or null if the token is malformed, forged or expired. */
export function readSession(token: string, secret: string, now = Date.now()): string | null {
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return null;
  const expected = sign(body, secret);
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as Payload;
    if (typeof p.u !== "string" || typeof p.exp !== "number" || p.exp * 1000 < now) return null;
    return p.u;
  } catch {
    return null;
  }
}
