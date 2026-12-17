import { consentUrl, redirectUri, signState } from "@/lib/mailAccounts";
import { HttpError, deps, json, publicOrigin, requirePerm, route } from "@/lib/http";

/**
 * Connect Google Account: a signed state (who, what for, 10 minutes) and Google's consent page to open. Google then
 * sends the browser to the callback below.
 */
export const POST = route(async (req) => {
  const { me } = await requirePerm(req, "email", "edit", { allUsers: true });
  if (!deps.sessionSecret) throw new HttpError(500, "SESSION_SECRET is not set on the server.");
  const origin = publicOrigin(req);
  try {
    return json({ url: consentUrl(signState(me.username, deps.sessionSecret), origin), redirectUri: redirectUri(origin) });
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
});
