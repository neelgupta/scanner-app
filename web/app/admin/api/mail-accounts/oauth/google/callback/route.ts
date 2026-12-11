import { GMAIL_SCOPE } from "@/lib/email";
import { USER_GMAIL_PURPOSE, exchangeCode, readState } from "@/lib/mailAccounts";
import { deps, publicOrigin, syncApiKeys } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * Where Google sends the browser back after Connect Google Account: an admin's system mailbox, or (USER_GMAIL_PURPOSE)
 * a user connecting their own Gmail for template emails in the web portal, who goes back to the portal instead.
 * The admin case: Public (a browser redirect carries no login): the
 * signed state is what allows it. Saves the mailbox (the same Gmail again updates the existing one), then goes back
 * to Email → Mail accounts with ?connected=1, or ?error=….
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const origin = publicOrigin(req);
  const back = (params: Record<string, string>) =>
    Response.redirect(`${origin}/admin/email/accounts?${new URLSearchParams(params)}`, 302);
  const state = q.get("state") ?? "";
  const forUser = readState(state, deps.sessionSecret, Date.now(), USER_GMAIL_PURPOSE);
  if (forUser) return userGmail(forUser, q, origin);
  const by = readState(state, deps.sessionSecret);
  if (!by) return back({ error: "The Google sign-in link expired or isn't valid. Click Connect Google Account again." });
  if (q.get("error")) return back({ error: q.get("error") === "access_denied" ? "Google access wasn't allowed." : `Google said: ${q.get("error")}` });
  const code = q.get("code");
  if (!code) return back({ error: "Google didn't send a sign-in code. Try again." });
  try {
    await syncApiKeys();
    const { email, refreshToken } = await exchangeCode(code, origin);
    const account = await deps.mailAccounts.upsertGoogle(email, refreshToken, by);
    console.log(`admin ${by} connected Gmail mailbox ${account.fromEmail}`);
    return back({ connected: "1" });
  } catch (e) {
    return back({ error: (e as Error).message });
  }
}

/** A user's own Gmail from the web portal: saved as their sending account; back to the portal's Email account page. */
async function userGmail(username: string, q: URLSearchParams, origin: string) {
  const back = (params: Record<string, string>) => Response.redirect(`${origin}/portal/account?${new URLSearchParams(params)}`, 302);
  if (q.get("error")) return back({ error: q.get("error") === "access_denied" ? "Google access wasn't allowed." : `Google said: ${q.get("error")}` });
  const code = q.get("code");
  if (!code) return back({ error: "Google didn't send a sign-in code. Try again." });
  const user = await deps.users.find(username);
  if (!user) return back({ error: "Your account was removed. Log in again." });
  try {
    await syncApiKeys();
    const { email, refreshToken } = await exchangeCode(code, origin, GMAIL_SCOPE);
    await deps.email.connectGmail(user.id, email, refreshToken);
    console.log(`${user.username} connected Gmail ${email} for template emails (web)`);
    return back({ connected: "1" });
  } catch (e) {
    return back({ error: (e as Error).message });
  }
}
