import { z } from "zod";
import { HttpError, deps, json, readJson, requireAdmin, route, writingUsers } from "@/lib/http";

export const dynamic = "force-dynamic";

const NewUserIn = z.object({
  username: z.string().trim().min(1).max(64),
  name: z.string().trim().max(100).optional(),
  password: z.string().min(8).max(200).optional(),
});

/** All users (no password hashes), sorted by username. */
export const GET = route((req) => {
  requireAdmin(req);
  return json({ users: deps.users.list().sort((a, b) => a.username.localeCompare(b.username)) });
});

/** Creates an app user; returns the password once (generated unless given). Admins are only made by `npm run seed`. */
export const POST = route(async (req) => {
  const me = requireAdmin(req);
  const parsed = NewUserIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Enter a username (and a password of at least 8 characters, if you set one).");
  const { username, name, password } = parsed.data;
  let pw: string;
  try {
    pw = await writingUsers(() => deps.users.setPassword(username, { name: name || undefined, password, create: true }));
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, (e as Error).message);
  }
  const created = username.trim().toLowerCase();
  console.log(`admin ${me.username} created user ${created}`);
  return json({ username: created, password: pw }, 201);
});
