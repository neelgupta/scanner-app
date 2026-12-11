import { z } from "zod";
import { HttpError, NOT_MANAGEABLE, canManage, deps, json, readJson, requirePermission, route } from "@/lib/http";
import { holdsAll } from "@/lib/permissions";

type Ctx = { params: Promise<{ username: string }> };

const RoleIn = z.object({ roleId: z.string().uuid().nullable() });

/**
 * Gives the user a role ({ roleId }), or takes it away ({ roleId: null }: an app user who can't open the admin panel).
 * Only roles whose permissions the caller has themselves, and only to accounts with less access than theirs. It applies
 * at once: the role is read on every request.
 */
export const PUT = route(async (req, ctx: Ctx) => {
  const me = await requirePermission(req, "users.roles");
  const user = await deps.users.find(decodeURIComponent((await ctx.params).username));
  if (!user) throw new HttpError(404, "No such user.");
  if (user.admin) throw new HttpError(400, "Admins already have every permission.");
  if (!canManage(me, user)) throw new HttpError(403, NOT_MANAGEABLE);
  const parsed = RoleIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Choose a role.");
  const { roleId } = parsed.data;
  const role = roleId ? await deps.roles.get(roleId) : null;
  if (roleId && !role) throw new HttpError(404, "That role no longer exists.");
  if (role && !holdsAll(me, role.permissions)) throw new HttpError(403, "You can only give roles whose permissions you have yourself.");
  await deps.users.update(user.username, { roleId });
  console.log(`${me.username} set the role of ${user.username} to ${role ? role.name : "none"}`);
  return json({ ok: true, role: role ? { id: role.id, name: role.name } : null });
});
