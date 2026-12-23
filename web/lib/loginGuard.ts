/**
 * What every password login goes through (the app's /login and the admin panel's): limits on failed tries, the login
 * log, an email when someone keeps failing on an admin account, and the panel's bot check (Cloudflare Turnstile).
 */
import { config } from "./config";
import { HttpError, clientIp, deps } from "./http";
import { type UserRecord, normalizeUsername } from "./users";

const TOO_MANY = "Too many failed attempts. Wait 15 minutes and try again.";
const ALERT_AFTER = 5;

/** The account a username or email means, so both names share one limit. */
async function accountFor(login: string): Promise<UserRecord | undefined> {
  return (await deps.users.find(login)) ?? (login.includes("@") ? await deps.users.findByEmail(login) : undefined);
}

/**
 * The user if the password is right. Only failed tries count: 5 per account from one address, 30 per address across
 * all accounts, and 100 an hour per account from everywhere (a guess spread over many addresses). Someone else's
 * wrong tries therefore don't lock you out from your own address.
 */
export async function checkPassword(req: Request, login: string, password: string): Promise<UserRecord> {
  const ip = clientIp(req);
  const account = await accountFor(login);
  const name = account?.username ?? normalizeUsername(login);
  const pair = `pair:${ip}|${name}`;
  const taken = await deps.security.take([
    { key: `ip:${ip}`, limit: 30, minutes: 15 },
    { key: pair, limit: 5, minutes: 15 },
    { key: `account:${name}`, limit: 100, minutes: 60 },
  ]);
  if (!taken) throw new HttpError(429, TOO_MANY);
  const user = await deps.users.verify(login, password);
  if (!user) {
    await failed(req, account, name, "wrong password");
    throw new HttpError(401, "Wrong username, email or password.");
  }
  await deps.security.forgive(taken);
  await deps.security.clear(pair);
  return user;
}

/** Logs a failed try, and emails the admin it was aimed at when they pile up (at most once an hour). */
export async function failed(req: Request, account: UserRecord | undefined, name: string, reason: string) {
  const ip = clientIp(req);
  await deps.security.log({ username: name, ip, ok: false, reason });
  if (!account?.admin || !account.email) return;
  if ((await deps.security.recentFailures(name, 15)) < ALERT_AFTER) return;
  if (!(await deps.security.take([{ key: `alert:${account.id}`, limit: 1, minutes: 60 }]))) return;
  const safeIp = ip.replace(/[^0-9a-fA-F.:]/g, "");
  // Not waited for: the answer to the login mustn't depend on the mail server.
  void deps.mail
    .routeAndSend({
      eventType: "general",
      to: account.email,
      subject: "NoKard: failed logins on your admin account",
      html: `<p>There have been ${ALERT_AFTER} or more failed logins on your NoKard admin account in the last 15 minutes. The latest came from ${safeIp || "an unknown address"}.</p><p>If this wasn't you, change your password and check Settings → Security in the admin panel.</p>`,
      sentBy: "login alert",
    })
    .catch((e) => console.warn(`Login alert email failed: ${(e as Error).message}`));
}

/** The site key when the bot check is on: both keys set in Settings → API keys (TURNSTILE_DISABLED=1 turns it off). */
export function turnstileSiteKey(): string | null {
  const { siteKey, secretKey } = config.turnstile;
  return siteKey && secretKey && process.env.TURNSTILE_DISABLED !== "1" ? siteKey : null;
}

export async function checkTurnstile(req: Request, token: string | undefined) {
  if (!turnstileSiteKey()) return;
  if (!token) throw new HttpError(400, "Complete the security check and try again.");
  const ip = clientIp(req);
  const form = new URLSearchParams({ secret: config.turnstile.secretKey, response: token });
  if (ip !== "unknown") form.set("remoteip", ip);
  let ok = false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form, signal: AbortSignal.timeout(10_000) });
    ok = ((await res.json()) as { success?: boolean }).success === true;
  } catch (e) {
    console.warn(`Turnstile check failed: ${(e as Error).message}`);
    throw new HttpError(503, "The security check can't be reached right now. Try again in a moment.");
  }
  if (!ok) throw new HttpError(400, "The security check failed. Try again.");
}
