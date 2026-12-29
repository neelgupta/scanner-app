import { z } from "zod";
import { HttpError, deps, json, readJson, route } from "@/lib/http";
import { ProfileFields, firstIssue } from "@/lib/profile";
import { sendCode } from "@/lib/verification";

const CodeIn = z.object({ username: ProfileFields.username.optional(), email: ProfileFields.email });

/**
 * Before sign-up: emails a code to the address. required: false when no mailbox is set up (the app then signs up
 * without one).
 */
export const POST = route(async (req) => {
  const parsed = CodeIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
  const { username, email } = parsed.data;
  if (username && (await deps.users.nameTaken(username))) throw new HttpError(409, "This username is taken. Choose another, or log in.");
  if (await deps.users.emailTaken(email)) throw new HttpError(409, "An account with this email already exists. Log in instead.");
  if (!(await deps.mail.canSend())) return json({ required: false });
  await sendCode(req, "signup", email);
  return json({ required: true });
});
