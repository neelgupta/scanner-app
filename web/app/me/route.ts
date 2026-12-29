import { z } from "zod";
import { HttpError, appLinkFor, deps, json, publicOrigin, readJson, requireUser, route } from "@/lib/http";
import { revokeGmail } from "@/lib/email";
import { ProfileFields, avatarUrl, firstIssue, toAvatar } from "@/lib/profile";

export const dynamic = "force-dynamic";

/** The account as it is now (the app checks this when it opens, so admin edits show up without logging out). */
export const GET = route(async (req) => {
  const user = await requireUser(req);
  const photo = await deps.users.photo(user.username);
  return json({
    username: user.username,
    name: user.name ?? null,
    email: user.email ?? null,
    phone: user.phone ?? null,
    usernameAuto: !!user.usernameAuto,
    loginName: user.loginName ?? null,
    admin: !!user.admin,
    ...(await appLinkFor(req, user)),
    // The web panel: the role and what it allows (lib/roles.ts). Admins can do everything.
    role: user.admin ? null : await deps.roles.forUser(user).then((r) => (r ? { id: r.id, name: r.name } : null)),
    permissions: await deps.roles.permissionsFor(user),
    photoUrl: photo ? avatarUrl(publicOrigin(req), user.username, photo.v, deps.sessionSecret) : null,
    ...(user.admin ? {} : { plan: await deps.billing.status(user.username) }),
  });
});

const MeIn = z.object({
  photo: ProfileFields.photo.optional(),
  phone: ProfileFields.phone.optional(),
  name: ProfileFields.name.optional(),
  loginName: ProfileFields.username.optional(),
});

/**
 * The user changes their own details from the app: profile photo (a data URL to set it, null to remove it), mobile
 * number, full name, and the username to log in with (Complete your profile).
 */
export const PATCH = route(async (req) => {
  const user = await requireUser(req);
  const parsed = MeIn.safeParse(await readJson(req, 5 * 1024 * 1024));
  if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
  const { photo, phone, name, loginName } = parsed.data;
  // The username first: if it's taken, nothing else is saved.
  if (loginName && !(await deps.users.setLoginName(user.username, loginName)))
    throw new HttpError(409, "This username is taken. Choose another.");
  if (phone || name) await deps.users.update(user.username, { phone, name });
  if (photo === undefined) return json({ ok: true, phone: phone ?? user.phone ?? null });
  if (photo === null) {
    await deps.users.clearPhoto(user.username);
    return json({ photoUrl: null });
  }
  let jpeg: Buffer;
  try {
    jpeg = await toAvatar(photo);
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  const v = await deps.users.setPhoto(user.username, jpeg);
  return json({ photoUrl: avatarUrl(publicOrigin(req), user.username, v, deps.sessionSecret) });
});

/**
 * The user deletes their own account (Profile → Delete account in the app). They type DELETE to confirm. Their
 * personal data is erased for good (see UserStore.eraseOwnAccount); payments and invoices are kept, as tax law needs.
 * Admins can't do this from the app: another admin removes them.
 */
export const DELETE = route(async (req) => {
  const user = await requireUser(req);
  const body = (await readJson(req)) as { confirm?: unknown };
  if (body.confirm !== "DELETE") throw new HttpError(400, "Type DELETE to confirm.");
  if (user.admin) throw new HttpError(400, "Admin accounts can't be deleted from the app. Ask another admin to remove it.");
  const erased = await deps.users.eraseOwnAccount(user.username);
  if (!erased) throw new HttpError(404, "This account was already removed.");
  if (erased.gmailToken) await revokeGmail(erased.gmailToken).catch(() => {});
  console.log(`${user.username} deleted their account (${erased.cards} cards erased)`);
  return json({ ok: true });
});
