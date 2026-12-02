import { z } from "zod";
import { statusOf } from "@/lib/billing";
import { HttpError, deps, json, readJson, requireAdmin, route } from "@/lib/http";

export const dynamic = "force-dynamic";

const NewUserIn = z.object({
  username: z.string().trim().min(1).max(64),
  name: z.string().trim().max(100).optional(),
  password: z.string().min(8).max(200).optional(),
});

/** All users (no password hashes), sorted by username, with when each was last active and their plan / free scans. */
export const GET = route(async (req) => {
  await requireAdmin(req);
  const [snapshot, accounts, settings, list] = await Promise.all([
    deps.stats.snapshot(),
    deps.billing.accounts(),
    deps.billing.settings(),
    deps.users.list(),
  ]);
  const stats = snapshot.users;
  const users = list
    .sort((a, b) => a.username.localeCompare(b.username))
    .map((u) => ({
      ...u,
      lastSeen: stats[u.username]?.lastSeen ?? null,
      plan: u.admin ? null : statusOf(accounts[u.username] ?? { freeUsed: 0 }, settings),
    }));
  return json({ users });
});

/** Creates an app user; returns the password once (generated unless given). Admins are only made by `npm run seed`. */
export const POST = route(async (req) => {
  const me = await requireAdmin(req);
  const parsed = NewUserIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Enter a username (and a password of at least 8 characters, if you set one).");
  const { username, name, password } = parsed.data;
  let pw: string;
  try {
    pw = await deps.users.setPassword(username, { name: name || undefined, password, create: true });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, (e as Error).message);
  }
  const created = username.trim().toLowerCase();
  console.log(`admin ${me.username} created user ${created}`);
  return json({ username: created, password: pw }, 201);
});
