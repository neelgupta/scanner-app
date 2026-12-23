/**
 * Login sessions: a signed token "<base64url payload>.<base64url HMAC-SHA256>".
 * The payload holds the username and expiry; the server checks the signature and that the user still exists.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_DAYS = 30;
/** Admin panel logins are shorter. */
export const PANEL_SESSION_HOURS = 12;
const TICKET_MINUTES = 10;

/** u = username, exp = expiry (seconds), iat = issued at (milliseconds). */
/** p = made by the admin panel's login; m = two-step login was done. */
type Payload = { u: string; exp: number; iat?: number; p?: 1; m?: 1; g?: 1 };

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const sign = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest();

function encode(payload: Payload, secret: string): string {
  const body = b64url(JSON.stringify(payload));
  return `${body}.${b64url(sign(body, secret))}`;
}

export function createSession(
  username: string,
  secret: string,
  now = Date.now(),
  opts: { hours?: number; panel?: boolean; mfa?: boolean } = {},
): string {
  const seconds = opts.hours ? opts.hours * 3600 : SESSION_DAYS * 86400;
  return encode(
    { u: username, exp: Math.floor(now / 1000) + seconds, iat: now, ...(opts.panel ? { p: 1 } : {}), ...(opts.mfa ? { m: 1 } : {}) },
    secret,
  );
}

/**
 * Proof that the first step of a panel login passed, while the code is asked for. Signed with its own key, so it is
 * never accepted as a session.
 */
export function createTicket(username: string, secret: string, method: "password" | "google", now = Date.now()): string {
  const payload: Payload = { u: username, exp: Math.floor(now / 1000) + TICKET_MINUTES * 60, iat: now, ...(method === "google" ? { g: 1 } : {}) };
  return encode(payload, `${secret}|two-step`);
}

export function readTicket(token: string, secret: string) {
  const t = readSessionInfo(token, `${secret}|two-step`);
  return t ? { username: t.username, issuedAt: t.issuedAt, method: t.google ? ("google" as const) : ("password" as const) } : null;
}

/** Returns the username, or null if the token is malformed, forged or expired. */
export function readSession(token: string, secret: string, now = Date.now()): string | null {
  return readSessionInfo(token, secret, now)?.username ?? null;
}

/** Username and when the login happened (0 for tokens from before this was recorded). */
export function readSessionInfo(
  token: string,
  secret: string,
  now = Date.now(),
): { username: string; issuedAt: number; panel: boolean; mfa: boolean; google: boolean } | null {
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return null;
  const expected = sign(body, secret);
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as Payload;
    if (typeof p.u !== "string" || typeof p.exp !== "number" || p.exp * 1000 < now) return null;
    return { username: p.u, issuedAt: typeof p.iat === "number" ? p.iat : 0, panel: p.p === 1, mfa: p.m === 1, google: p.g === 1 };
  } catch {
    return null;
  }
}
