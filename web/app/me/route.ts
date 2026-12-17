import { z } from "zod";
import { HttpError, appLinkFor, deps, json, publicOrigin, readJson, requireUser, route } from "@/lib/http";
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
    admin: !!user.admin,
    ...(await appLinkFor(req, user)),
    // The web panel: the role and what it allows (lib/roles.ts). Admins can do everything.
    role: user.admin ? null : await deps.roles.forUser(user).then((r) => (r ? { id: r.id, name: r.name } : null)),
    permissions: await deps.roles.permissionsFor(user),
    photoUrl: photo ? avatarUrl(publicOrigin(req), user.username, photo.v, deps.sessionSecret) : null,
    ...(user.admin ? {} : { plan: await deps.billing.status(user.username) }),
  });
});

const MeIn = z.object({ photo: ProfileFields.photo.optional(), phone: ProfileFields.phone.optional() });

/**
 * The user changes their own details from the app: profile photo (a data URL to set it, null to remove it) and/or
 * mobile number (asked after signing up with Google, which doesn't share it).
 */
export const PATCH = route(async (req) => {
  const user = await requireUser(req);
  const parsed = MeIn.safeParse(await readJson(req, 5 * 1024 * 1024));
  if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
  const { photo, phone } = parsed.data;
  if (phone) await deps.users.update(user.username, { phone });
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
