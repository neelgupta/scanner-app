import { z } from "zod";
import { HttpError, deps, json, readJson, requireAdmin, route } from "@/lib/http";

type Ctx = { params: Promise<{ username: string }> };

const UpdateUserIn = z.object({ name: z.string().trim().max(100).nullable() });

async function target(ctx: Ctx) {
  const user = await deps.users.find(decodeURIComponent((await ctx.params).username));
  if (!user) throw new HttpError(404, "No such user.");
  return user;
}

const adminCount = async () => (await deps.users.list()).filter((u) => u.admin).length;

/** Renames a user (the full name; the username stays). */
export const PATCH = route(async (req, ctx: Ctx) => {
  await requireAdmin(req);
  const user = await target(ctx);
  const parsed = UpdateUserIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Invalid change.");
  await deps.users.update(user.username, { name: parsed.data.name });
  return json({ ok: true });
});

/** Removes the user; they're signed out immediately. */
export const DELETE = route(async (req, ctx: Ctx) => {
  const me = await requireAdmin(req);
  const user = await target(ctx);
  if (user.username === me.username) throw new HttpError(400, "You can't remove your own account.");
  if (user.admin && (await adminCount()) <= 1) throw new HttpError(400, "There must be at least one admin.");
  await deps.users.remove(user.username);
  await deps.stats.forget(user.username);
  await deps.billing.forget(user.username);
  console.log(`admin ${me.username} removed user ${user.username}`);
  return json({ ok: true });
});
