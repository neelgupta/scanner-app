import { GMAIL_SCOPE } from "@/lib/email";
import { HttpError, deps, json, publicOrigin, requireUser, route } from "@/lib/http";
import { USER_GMAIL_PURPOSE, consentUrl, signState } from "@/lib/mailAccounts";

/**
 * Connect Gmail from the web portal: Google's consent page to open (send email only), with a signed state (who, 10
 * minutes). Google then sends the browser to the shared callback, which saves it and returns to /portal/account.
 * The app connects Gmail differently (a one-time code from the phone, POST /email/gmail).
 */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  if (!deps.sessionSecret) throw new HttpError(500, "SESSION_SECRET is not set on the server.");
  try {
    const state = signState(user.username, deps.sessionSecret, Date.now(), USER_GMAIL_PURPOSE);
    return json({ url: consentUrl(state, publicOrigin(req), [GMAIL_SCOPE, "https://www.googleapis.com/auth/userinfo.email"]) });
  } catch {
    throw new HttpError(400, "Gmail sending isn't set up on the server yet. Use SMTP, or ask the admin.");
  }
});
