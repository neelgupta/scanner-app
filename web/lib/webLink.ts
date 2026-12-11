/**
 * "Open on the web" from the app: one-time codes that sign a Google-account user in to the web portal without typing
 * anything. The app (already logged in) asks for a link; the browser opens it with the code in the address's #
 * part (never sent to servers or kept in logs); the portal swaps it for a login. A code works once, for 2 minutes.
 * Kept in memory: a server restart only means opening the link again.
 */
import { randomBytes } from "node:crypto";

const TTL_MS = 2 * 60_000;

const store = globalThis as { __nokardWebCodes?: Map<string, { username: string; until: number }> };
const codes = (store.__nokardWebCodes ??= new Map());

export function issueWebCode(username: string, now = Date.now()): string {
  for (const [k, v] of codes) if (v.until < now) codes.delete(k);
  const code = randomBytes(32).toString("base64url");
  codes.set(code, { username, until: now + TTL_MS });
  return code;
}

/** The username the code was for, once (it's used up either way), or null if unknown or expired. */
export function redeemWebCode(code: string, now = Date.now()): string | null {
  const hit = codes.get(code);
  codes.delete(code);
  return hit && hit.until >= now ? hit.username : null;
}
