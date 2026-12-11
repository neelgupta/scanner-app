import { HttpError, deps, json, readJson, requirePermission, route } from "@/lib/http";
import { holdsAll } from "@/lib/permissions";
import { RoleNameTaken } from "@/lib/roles";
import { parseRole } from "../input";

type Ctx = { params: Promise<{ id: string }> };

const NOT_YOURS = "This role has permissions you don't have, so only someone who has them can change it.";

async function target(ctx: Ctx) {
  const role = await deps.roles.get((await ctx.params).id);
  if (!role) throw new HttpError(404, "No such role.");
  return role;
}

/** Changes the role's name, description and permissions; its users get the new permissions at once. */
export const PATCH = route(async (req, ctx: Ctx) => {
  const me = await requirePermission(req, "roles.manage");
  const role = await target(ctx);
  if (!holdsAll(me, role.permissions)) throw new HttpError(403, NOT_YOURS);
  const input = parseRole(await readJson(req));
  if (!holdsAll(me, input.permissions)) throw new HttpError(403, "You can only give a role permissions you have yourself.");
  try {
    const updated = await deps.roles.update(role.id, input);
    if (!updated) throw new HttpError(404, "No such role.");
    console.log(`${me.username} changed the role ${updated.name}`);
    return json({ role: updated });
  } catch (e) {
    if (e instanceof RoleNameTaken) throw new HttpError(409, e.message);
    throw e;
  }
});

/** Deletes the role. Its users stay app users but can't open the admin panel until they get another role. */
export const DELETE = route(async (req, ctx: Ctx) => {
  const me = await requirePermission(req, "roles.manage");
  const role = await target(ctx);
  if (!holdsAll(me, role.permissions)) throw new HttpError(403, NOT_YOURS);
  await deps.roles.remove(role.id);
  console.log(`${me.username} deleted the role ${role.name} (${role.members} users lost it)`);
  return json({ ok: true });
});
