/** Email verification: sending the codes, and what an unverified address may not do. */
import type { CodePurpose } from "./emailCodes";
import { HttpError, clientIp, deps } from "./http";
import type { UserRecord } from "./users";

export const WRONG_CODE = "That code isn't right or has expired. Check the latest email, or ask for a new code.";

/** Emails a new code. Limited per address and per caller, so nobody's inbox can be flooded. */
export async function sendCode(req: Request, purpose: CodePurpose, email: string): Promise<void> {
  const allowed = await deps.security.take([
    { key: `code-ip:${clientIp(req)}`, limit: 10, minutes: 60 },
    { key: `code-to:${email.toLowerCase()}`, limit: 3, minutes: 15 },
  ]);
  if (!allowed) throw new HttpError(429, "Too many codes requested. Wait 15 minutes and try again.");
  const code = await deps.emailCodes.create(purpose, email, deps.sessionSecret);
  const [subject, why] =
    purpose === "signup"
      ? ["NoKard: confirm your email", "Enter this code in the app to create your account."]
      : ["NoKard: set a new password", "Enter this code in the app to set a new password."];
  // Not waited for: how long the mail server takes mustn't show whether the account exists.
  void deps.mail
    .sendNow({
      eventType: "general",
      to: email,
      subject,
      html: `<p>${why}</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>It works for 10 minutes. If you didn't ask for it, you can ignore this email.</p>`,
      sentBy: "verification code",
    })
    .catch((e) => console.warn(`Code email failed: ${(e as Error).message}`));
}

/**
 * Before a Google account is linked to an existing account by its email: that account must have proved the address,
 * or whoever signed up with someone else's email would share what its owner adds later. Without a mailbox no address
 * can be proved, so linking works as before.
 */
export async function assertCanLinkGoogle(user: UserRecord): Promise<void> {
  if (user.emailVerified || !(await deps.mail.canSend())) return;
  throw new HttpError(409, "An account with this email already exists. Use \"Forgot password?\" once to confirm the email is yours, then Google sign-in works.");
}
