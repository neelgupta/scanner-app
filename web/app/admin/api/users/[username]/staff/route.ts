import { HttpError, deps, json, requireAdmin, route } from "@/lib/http";

type Ctx = { params: Promise<{ username: string }> };

async function target(ctx: Ctx) {
  const user = await deps.users.find(decodeURIComponent((await ctx.params).username));
  if (!user) throw new HttpError(404, "No such user.");
  if (user.admin) throw new HttpError(400, "Admins already have the admin panel.");
  return user;
}

/**
 * Makes an app user staff: they log in to the admin panel with their own username and password and can see the
 * dashboard, users, cards and AI usage, add users and edit regular users' details. They keep using the app as before.
 */
export const POST = route(async (req, ctx: Ctx) => {
  const me = await requireAdmin(req);
  const user = await target(ctx);
  await deps.users.update(user.username, { staff: true });
  console.log(`admin ${me.username} made ${user.username} staff`);
  return json({ ok: true });
});

/** Takes the admin panel away again; they stay an app user. */
export const DELETE = route(async (req, ctx: Ctx) => {
  const me = await requireAdmin(req);
  const user = await target(ctx);
  await deps.users.update(user.username, { staff: false });
  console.log(`admin ${me.username} removed ${user.username} from staff`);
  return json({ ok: true });
});
