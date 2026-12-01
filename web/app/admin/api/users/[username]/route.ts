import { z } from "zod";
import { HttpError, deps, json, readJson, requireAdmin, route, writingUsers } from "@/lib/http";

type Ctx = { params: Promise<{ username: string }> };

const UpdateUserIn = z.object({ name: z.string().trim().max(100).nullable().optional(), admin: z.boolean().optional() });

async function target(ctx: Ctx) {
  const user = deps.users.find(decodeURIComponent((await ctx.params).username));
  if (!user) throw new HttpError(404, "No such user.");
  return user;
}

const adminCount = () => deps.users.list().filter((u) => u.admin).length;

/** Rename, or give/take admin access. Keeps at least one admin; you can't demote yourself. */
export const PATCH = route(async (req, ctx: Ctx) => {
  const me = requireAdmin(req);
  const user = await target(ctx);
  const parsed = UpdateUserIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Invalid change.");
  if (parsed.data.admin === false && user.admin) {
    if (user.username === me.username) throw new HttpError(400, "You can't remove your own admin access.");
    if (adminCount() <= 1) throw new HttpError(400, "There must be at least one admin.");
  }
  await writingUsers(() => deps.users.update(user.username, parsed.data));
  return json({ ok: true });
});

/** Removes the user; they're signed out immediately. */
export const DELETE = route(async (req, ctx: Ctx) => {
  const me = requireAdmin(req);
  const user = await target(ctx);
  if (user.username === me.username) throw new HttpError(400, "You can't remove your own account.");
  if (user.admin && adminCount() <= 1) throw new HttpError(400, "There must be at least one admin.");
  await writingUsers(() => deps.users.remove(user.username));
  console.log(`admin ${me.username} removed user ${user.username}`);
  return json({ ok: true });
});
