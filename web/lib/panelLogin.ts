/**
 * The admin panel's login. The password (or Google) is the first step; admins, and roles that reach other people's
 * data (needsTwoStep), then enter a code from an authenticator app. Only the session made here opens /admin/api: a login from the app's /login doesn't.
 */
import QRCode from "qrcode";
import { twoStepRequired } from "./config";
import { HttpError, clientIp, deps, json } from "./http";
import { PANEL_SESSION_HOURS, createSession, createTicket, readTicket } from "./session";
import { newTotpSecret, otpauthUrl } from "./totp";
import { failed } from "./loginGuard";
import { needsTwoStep } from "./permissions";
import type { UserRecord } from "./users";

const asksForCode = async (user: UserRecord) => needsTwoStep(await deps.roles.permissionsFor(user));

async function signIn(req: Request, user: UserRecord, method: "password" | "google", mfa: boolean): Promise<string> {
  await deps.security.log({ username: user.username, ip: clientIp(req), ok: true, reason: method });
  if (!user.admin) {
    await deps.stats.record(user.username, "login");
    await deps.activity.log(user, { kind: "action", name: "logged_in", detail: { method }, channel: "web", appVersion: null });
  }
  return createSession(user.username, deps.sessionSecret, Date.now(), { hours: PANEL_SESSION_HOURS, panel: true, mfa });
}

/** After the password or Google sign-in was right. */
export async function firstStep(req: Request, user: UserRecord, method: "password" | "google"): Promise<Response> {
  if (!twoStepRequired() || !(await asksForCode(user))) return json({ token: await signIn(req, user, method, false) });
  const ticket = createTicket(user.username, deps.sessionSecret, method);
  const mfa = await deps.security.mfa(user.id);
  if (mfa.enabled) return json({ step: "code", ticket });
  const secret = newTotpSecret();
  await deps.security.startMfa(user.id, secret);
  const qr = await QRCode.toDataURL(otpauthUrl(secret, user.email ?? user.username), { margin: 1, width: 220 });
  return json({ step: "setup", ticket, secret, qr });
}

/** The second step's code: from the authenticator app, or a backup code. The first one also turns two-step login on. */
export async function secondStep(req: Request, ticket: string, code: string): Promise<Response> {
  const t = readTicket(ticket, deps.sessionSecret);
  const user = t ? await deps.users.find(t.username) : undefined;
  if (!t || !user || !(await asksForCode(user)) || (user.passwordChanged && t.issuedAt < Date.parse(user.passwordChanged)))
    throw new HttpError(400, "This login took too long. Start again.");
  const taken = await deps.security.take([{ key: `code:${user.id}`, limit: 5, minutes: 15 }]);
  if (!taken) throw new HttpError(429, "Too many wrong codes. Wait 15 minutes and try again.");
  const { enabled } = await deps.security.mfa(user.id);
  const ok = (await deps.security.useTotp(user.id, code)) || (await deps.security.useBackupCode(user.id, code));
  if (!ok) {
    await failed(req, user, user.username, "wrong code");
    // 400, not 401: the panel reads 401 as "your login has expired".
    throw new HttpError(400, "That code isn't right. Enter the current one from your authenticator app.");
  }
  await deps.security.forgive(taken);
  const backupCodes = enabled ? undefined : await deps.security.issueBackupCodes(user.id);
  return json({ token: await signIn(req, user, t.method, true), backupCodes });
}
