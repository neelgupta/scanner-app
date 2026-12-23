import { z } from "zod";
import { HttpError, clientIp, clientOf, deps, json, limits, publicOrigin, readJson, route } from "@/lib/http";
import { ProfileFields, avatarUrl, firstIssue, toAvatar } from "@/lib/profile";
import { createSession } from "@/lib/session";
import { WRONG_CODE } from "@/lib/verification";

/** The same details as Add user in the admin panel. */
const RegisterIn = z.object({
  username: ProfileFields.username,
  name: ProfileFields.name,
  email: ProfileFields.email,
  phone: ProfileFields.phone,
  password: ProfileFields.password,
  photo: ProfileFields.photo.optional(),
  /** From /register/code. Apps from before it send none: their account's email stays unverified. */
  code: z.string().trim().max(10).optional(),
});

/** Sign-up in the app: username, full name, email, mobile, password and an optional photo → logged in, with the free scans. */
export const POST = route(async (req) => {
  if (!deps.sessionSecret) throw new HttpError(500, "SESSION_SECRET is not set on the server.");
  const parsed = RegisterIn.safeParse(await readJson(req, 5 * 1024 * 1024));
  if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
  const { username, name, email, phone, password, photo, code } = parsed.data;
  if (!limits.register(clientIp(req))) throw new HttpError(429, "Too many sign-ups from this network. Try again in an hour.");
  if (await deps.users.findAny(username)) throw new HttpError(409, "This username is taken. Choose another, or log in.");
  if (await deps.users.emailTaken(email)) throw new HttpError(409, "An account with this email already exists. Log in instead.");
  if (code && !(await deps.emailCodes.check("signup", email, code, deps.sessionSecret))) throw new HttpError(400, WRONG_CODE);
  let jpeg: Buffer | undefined;
  try {
    if (photo) jpeg = await toAvatar(photo);
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  try {
    await deps.users.setPassword(username, { name, email, phone, password, create: true });
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  if (code) {
    await deps.users.markEmailVerified(username);
    await deps.emailCodes.use("signup", email);
  }
  const photoV = jpeg ? await deps.users.setPhoto(username, jpeg) : null;
  await deps.stats.record(username, "login");
  const created = await deps.users.find(username);
  if (created) await deps.activity.log(created, { kind: "action", name: "signed_up", detail: { method: "password" }, ...clientOf(req) });
  console.log(`new sign-up: ${username}`);
  deps.mailTriggers.fire("user_registered", username);
  return json(
    {
      token: createSession(username, deps.sessionSecret),
      user: {
        username,
        name,
        email,
        phone,
        admin: false,
        photoUrl: photoV === null ? null : avatarUrl(publicOrigin(req), username, photoV, deps.sessionSecret),
      },
      plan: await deps.billing.status(username),
    },
    201,
  );
});
