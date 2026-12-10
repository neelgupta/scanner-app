import { exchangeCode, readState } from "@/lib/mailAccounts";
import { deps, publicOrigin, syncApiKeys } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * Where Google sends the admin back after Connect Google Account. Public (a browser redirect carries no login): the
 * signed state is what allows it. Saves the mailbox (the same Gmail again updates the existing one), then goes back
 * to Email → Mail accounts with ?connected=1, or ?error=….
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const origin = publicOrigin(req);
  const back = (params: Record<string, string>) =>
    Response.redirect(`${origin}/admin/email/accounts?${new URLSearchParams(params)}`, 302);
  const by = readState(q.get("state") ?? "", deps.sessionSecret);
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
