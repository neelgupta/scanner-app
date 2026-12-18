import { randomBytes } from "node:crypto";
import { z } from "zod";
import { GoogleAuthError, googleClientIds, verifyGoogleIdToken } from "@/lib/googleAuth";
import { config } from "@/lib/config";
import { HttpError, clientIp, clientOf, deps, json, limits, publicOrigin, readJson, route } from "@/lib/http";
import { avatarUrl, toAvatar } from "@/lib/profile";
import { createSession } from "@/lib/session";
import type { UserRecord } from "@/lib/users";

const GoogleIn = z.object({
  idToken: z.string().min(20).max(5000),
  /** From the web panel's login: only existing accounts get in; none is ever created. */
  panel: z.boolean().optional(),
});

/** The web client ID for the admin panel's "Sign in with Google" button (public, like any OAuth client ID). */
export const GET = route(async () => {
  const clientId = config.google.webClientId || googleClientIds()[0] || null;
  return json({ clientId });
});

/** Google's profile photo, as ours (256 × 256); null if it can't be fetched. "=s96-c" → "=s512-c" for a sharper one. */
async function googlePhoto(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url.replace(/=s\d+(-c)?$/, "=s512-c"), { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    return await toAvatar(Buffer.from(await res.arrayBuffer()).toString("base64"));
  } catch {
    return null;
  }
}

/**
 * "Continue with Google" from the app. The app sends the ID token Google Sign-In gave it; then:
 * - the Google account is linked to a user → log in;
 * - a user has the same (verified) email → link Google to that account and log in;
 * - otherwise → create the account (name, email and photo from Google, a username from the email), with the free
 *   scans. The mobile number is still missing then, so the answer says so (needsPhone) and the app asks for it.
 * From the web panel (panel: true) only existing accounts get in; none is ever created.
 */
export const POST = route(async (req) => {
  if (!deps.sessionSecret) throw new HttpError(500, "SESSION_SECRET is not set on the server.");
  const parsed = GoogleIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Google sign-in failed. Try again.");
  if (!limits.login(`google:${clientIp(req)}`)) throw new HttpError(429, "Too many sign-in attempts. Wait 15 minutes and try again.");

  let g;
  try {
    g = await verifyGoogleIdToken(parsed.data.idToken);
  } catch (e) {
    if (e instanceof GoogleAuthError) throw new HttpError(401, e.message);
    throw e;
  }

  if (parsed.data.panel) {
    const found = (await deps.users.findByGoogle(g.sub)) ?? (await deps.users.findByEmail(g.email));
    if (!found) throw new HttpError(403, `No NoKard account uses ${g.email}. Sign up in the NoKard app first.`);
  }

  let user: UserRecord | undefined = await deps.users.findByGoogle(g.sub);
  let created = false;
  if (!user) {
    user = await deps.users.findByEmail(g.email);
    if (user) {
      if (user.googleSub && user.googleSub !== g.sub) throw new HttpError(409, "This email is linked to a different Google account.");
      await deps.users.linkGoogle(user.username, g.sub, g.email);
      console.log(`google: linked ${g.email} to ${user.username}`);
    } else {
      if (!limits.register(clientIp(req))) throw new HttpError(429, "Too many sign-ups from this network. Try again in an hour.");
      const username = await deps.users.freeUsername(g.email);
      // No password: they sign in with Google (the admin can set one later with Reset password).
      await deps.users.setPassword(username, {
        name: g.name?.trim() || username,
        email: g.email,
        password: randomBytes(24).toString("base64url"),
        create: true,
      });
      await deps.users.linkGoogle(username, g.sub, g.email);
      user = (await deps.users.find(username))!;
      created = true;
      console.log(`google: new sign-up ${username} (${g.email})`);
      deps.mailTriggers.fire("user_registered", username);
    }
  }

  // Use Google's photo when the user has none yet.
  let photo = await deps.users.photo(user.username);
  if (!photo && g.picture) {
    const jpeg = await googlePhoto(g.picture);
    if (jpeg) photo = { image: jpeg, v: await deps.users.setPhoto(user.username, jpeg) };
  }

  if (!user.admin) {
    await deps.stats.record(user.username, "login");
    const from = parsed.data.panel ? { channel: "web" as const, appVersion: null } : clientOf(req);
    await deps.activity.log(user, { kind: "action", name: created ? "signed_up" : "logged_in", detail: { method: "google" }, ...from });
  }
  return json(
    {
      token: createSession(user.username, deps.sessionSecret),
      user: {
        username: user.username,
        name: user.name ?? null,
        email: user.email ?? g.email,
        phone: user.phone ?? null,
        admin: !!user.admin,
        photoUrl: photo ? avatarUrl(publicOrigin(req), user.username, photo.v, deps.sessionSecret) : null,
      },
      created,
      needsPhone: !user.phone,
      ...(user.admin ? {} : { plan: await deps.billing.status(user.username) }),
    },
    created ? 201 : 200,
  );
});
