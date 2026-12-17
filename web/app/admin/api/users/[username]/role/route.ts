import { z } from "zod";
import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";

type Ctx = { params: Promise<{ username: string }> };

const RoleIn = z.object({ roleId: z.union([z.string().uuid(), z.null()]) });

/** Gives a user a role ({ roleId }), or puts them back on the default role ({ roleId: null }). Not for admins. */
export const PUT = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "roles", "edit");
  const user = await deps.users.find(decodeURIComponent((await ctx.params).username));
  if (!user) throw new HttpError(404, "No such user.");
  if (user.admin) throw new HttpError(400, "Admins can already do everything; they don't need a role.");
  const parsed = RoleIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Pick a role.");
  let roleId = parsed.data.roleId;
  if (roleId) {
    const role = await deps.roles.get(roleId);
    if (!role) throw new HttpError(404, "That role doesn't exist any more.");
    if (role.isDefault) roleId = null; // the default role is "no role picked"
  }
  await deps.users.update(user.username, { roleId });
  console.log(`${me.username} set ${user.username}'s role to ${roleId ?? "the default role"}`);
  return json({ ok: true });
});
