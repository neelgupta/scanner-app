import { z } from "zod";
import { HttpError, appLinkFor, clientOf, deps, json, publicOrigin, readJson, route } from "@/lib/http";
import { checkPassword } from "@/lib/loginGuard";
import { avatarUrl } from "@/lib/profile";
import { createSession } from "@/lib/session";

const LoginIn = z.object({ username: z.string().min(1).max(100), password: z.string().min(1).max(200) });

/** Username or email + password → a 30-day session token. */
export const POST = route(async (req) => {
  if (!deps.sessionSecret) throw new HttpError(500, "SESSION_SECRET is not set on the server.");
  const parsed = LoginIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Enter a username and password.");
  const { username, password } = parsed.data;
  const user = await checkPassword(req, username, password);
  const photo = await deps.users.photo(user.username);
  if (!user.admin) {
    await deps.stats.record(user.username, "login");
    await deps.activity.log(user, { kind: "action", name: "logged_in", detail: { method: "password" }, ...clientOf(req) });
  }
  return json({
    token: createSession(user.username, deps.sessionSecret),
    user: {
      username: user.username,
      name: user.name ?? null,
      email: user.email ?? null,
      phone: user.phone ?? null,
      usernameAuto: !!user.usernameAuto,
      loginName: user.loginName ?? null,
      admin: !!user.admin,
      ...(await appLinkFor(req, user)),
      photoUrl: photo ? avatarUrl(publicOrigin(req), user.username, photo.v, deps.sessionSecret) : null,
    },
    ...(user.admin ? {} : { plan: await deps.billing.status(user.username) }),
  });
});
