import { z } from "zod";
import { GoogleAuthError, verifyGoogleIdToken } from "@/lib/googleAuth";
import { HttpError, clientIp, deps, json, readJson, route } from "@/lib/http";
import { checkPassword, checkTurnstile, turnstileSiteKey } from "@/lib/loginGuard";
import { firstStep } from "@/lib/panelLogin";
import { assertCanLinkGoogle } from "@/lib/verification";

export const dynamic = "force-dynamic";

/** What the login screen needs before anyone is signed in. */
export const GET = route(async () => json({ turnstileSiteKey: turnstileSiteKey() }));

const LoginIn = z.union([
  z.object({ username: z.string().min(1).max(100), password: z.string().min(1).max(200), captcha: z.string().max(3000).optional() }),
  z.object({ idToken: z.string().min(20).max(5000) }),
]);

/** Step one of the panel login: username or email + password, or Google (existing accounts only). */
export const POST = route(async (req) => {
  if (!deps.sessionSecret) throw new HttpError(500, "SESSION_SECRET is not set on the server.");
  const parsed = LoginIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Enter a username and password.");
  const body = parsed.data;

  if ("password" in body) {
    await checkTurnstile(req, body.captcha);
    return firstStep(req, await checkPassword(req, body.username, body.password), "password");
  }

  if (!(await deps.security.take([{ key: `google:${clientIp(req)}`, limit: 30, minutes: 15 }])))
    throw new HttpError(429, "Too many sign-in attempts. Wait 15 minutes and try again.");
  let g;
  try {
    g = await verifyGoogleIdToken(body.idToken);
  } catch (e) {
    if (e instanceof GoogleAuthError) throw new HttpError(401, e.message);
    throw e;
  }
  const linked = await deps.users.findByGoogle(g.sub);
  const user = linked ?? (await deps.users.findByEmail(g.email));
  if (!user) throw new HttpError(403, `No NoKard account uses ${g.email}. Sign up in the NoKard app first.`);
  if (!linked) {
    if (user.googleSub && user.googleSub !== g.sub) throw new HttpError(409, "This email is linked to a different Google account.");
    await assertCanLinkGoogle(user);
    await deps.users.linkGoogle(user.username, g.sub, g.email);
  }
  return firstStep(req, user, "google");
});
