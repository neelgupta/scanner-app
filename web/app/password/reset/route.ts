import { z } from "zod";
import { HttpError, clientIp, deps, json, readJson, route } from "@/lib/http";
import { ProfileFields, firstIssue } from "@/lib/profile";
import { WRONG_CODE } from "@/lib/verification";

const ResetIn = z.object({
  login: z.string().trim().min(1).max(100),
  code: z.string().trim().min(6).max(10),
  password: ProfileFields.password,
});

/** The code from the email + a new password. Signs out every earlier login, and confirms the email address. */
export const POST = route(async (req) => {
  const parsed = ResetIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
  const { login, code, password } = parsed.data;
  if (!(await deps.security.take([{ key: `reset-ip:${clientIp(req)}`, limit: 30, minutes: 15 }])))
    throw new HttpError(429, "Too many tries. Wait 15 minutes and try again.");
  const user = (await deps.users.find(login)) ?? (login.includes("@") ? await deps.users.findByEmail(login) : undefined);
  if (!user?.email || !(await deps.emailCodes.check("password", user.email, code, deps.sessionSecret))) throw new HttpError(400, WRONG_CODE);
  await deps.users.setPassword(user.username, { password, create: false });
  await deps.users.markEmailVerified(user.username);
  await deps.emailCodes.use("password", user.email);
  // A new password: earlier wrong tries no longer matter.
  await deps.security.clear(`account:${user.username}`);
  await deps.security.clear(`pair:${clientIp(req)}|${user.username}`);
  return json({ ok: true });
});
