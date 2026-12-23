import { z } from "zod";
import { HttpError, deps, json, readJson, route } from "@/lib/http";
import { sendCode } from "@/lib/verification";

const ForgotIn = z.object({ login: z.string().trim().min(1).max(100) });

/** Emails a reset code to the account's address. The answer is the same whether or not there is such an account. */
export const POST = route(async (req) => {
  const parsed = ForgotIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Enter your username or email.");
  if (!(await deps.mail.canSend())) throw new HttpError(503, "Password reset by email isn't set up yet. Ask your admin to reset your password.");
  const { login } = parsed.data;
  const user = (await deps.users.find(login)) ?? (login.includes("@") ? await deps.users.findByEmail(login) : undefined);
  if (user?.email) await sendCode(req, "password", user.email);
  return json({ ok: true });
});
