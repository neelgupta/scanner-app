import { z } from "zod";
import { statusOf } from "@/lib/billing";
import { dayKey } from "@/lib/stats";
import { HttpError, deps, json, publicOrigin, readJson, requirePerm, route } from "@/lib/http";
import { ProfileFields, avatarUrl, firstIssue, toAvatar } from "@/lib/profile";

export const dynamic = "force-dynamic";

/** The same details as signing up in the app; the password is generated when left out. */
const NewUserIn = z.object({
  username: ProfileFields.username,
  name: ProfileFields.name,
  email: ProfileFields.email,
  phone: ProfileFields.phone,
  password: ProfileFields.password.optional(),
  photo: ProfileFields.photo.optional(),
});

/** All users (no password hashes), sorted by username, with their photo, when each was last active and their plan. */
export const GET = route(async (req) => {
  await requirePerm(req, "users", "view");
  const [snapshot, accounts, settings, list, roles] = await Promise.all([
    deps.stats.snapshot(),
    deps.billing.accounts(),
    deps.billing.settings(),
    deps.users.list(),
    deps.roles.list(),
  ]);
  const stats = snapshot.users;
  const since30 = dayKey(new Date(Date.now() - 29 * 86400_000));
  const origin = publicOrigin(req);
  const users = list
    .sort((a, b) => a.username.localeCompare(b.username))
    .map(({ photoV, ...u }) => ({
      ...u,
      photoUrl: photoV === null ? null : avatarUrl(origin, u.username, photoV, deps.sessionSecret),
      lastSeen: stats[u.username]?.lastSeen ?? null,
      scans: stats[u.username]?.totalScans ?? 0,
      scans30: Object.entries(stats[u.username]?.days ?? {}).reduce((n, [d, v]) => (d >= since30 ? n + v.scans : n), 0),
      plan: u.admin ? null : statusOf(accounts[u.username] ?? { freeUsed: 0 }, settings),
    }));
  // For showing each user's role (roleId null: the default role).
  return json({ users, roles: roles.map((r) => ({ id: r.id, name: r.name, isDefault: r.isDefault })) });
});

/** Creates an app user; returns the password once (generated unless given). Admins are only made by `npm run seed`. */
export const POST = route(async (req) => {
  const { me } = await requirePerm(req, "users", "create");
  const parsed = NewUserIn.safeParse(await readJson(req, 5 * 1024 * 1024));
  if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
  const { username, name, email, phone, password, photo } = parsed.data;
  if (await deps.users.nameTaken(username)) throw new HttpError(409, `The username "${username}" is taken.`);
  if (await deps.users.emailTaken(email)) throw new HttpError(409, "Another account already uses this email.");
  let jpeg: Buffer | undefined;
  try {
    if (photo) jpeg = await toAvatar(photo); // check the photo before creating anything
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  let pw: string;
  try {
    pw = await deps.users.setPassword(username, { name, email, phone, password, create: true });
    // The admin vouches for the address they typed.
    if (email) await deps.users.markEmailVerified(username);
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  if (jpeg) await deps.users.setPhoto(username, jpeg);
  console.log(`admin ${me.username} created user ${username}`);
  return json({ username, password: pw }, 201);
});
