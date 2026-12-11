import { json, publicOrigin, requireUser, route } from "@/lib/http";
import { issueWebCode } from "@/lib/webLink";

/**
 * "Open on the web" in the app: the address of the web portal to open in the browser, for this account.
 * - Signed in with Google (a Google account linked): a one-time link that logs straight in (mode "auto").
 * - Otherwise: the portal's login with the username filled in; they type their password there (mode "password").
 * The address is the one the phone reached this server at, so the phone's browser can open it too.
 */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  const origin = publicOrigin(req);
  if (user.googleSub) {
    const code = issueWebCode(user.username);
    console.log(`${user.username} opened the web portal from the app`);
    return json({ mode: "auto", url: `${origin}/portal/dashboard#code=${code}` });
  }
  return json({ mode: "password", url: `${origin}/portal/dashboard?login=${encodeURIComponent(user.username)}` });
});
