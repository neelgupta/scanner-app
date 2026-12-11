import { HttpError, deps, json, readJson, requirePermission, route } from "@/lib/http";
import { holdsAll } from "@/lib/permissions";
import { RoleNameTaken } from "@/lib/roles";
import { parseRole } from "./input";

export const dynamic = "force-dynamic";

/** Every role, with how many users have it (the Roles page; the Users page lists them to assign). */
export const GET = route(async (req) => {
  await requirePermission(req, "roles.manage", "users.roles");
  const [roles, users] = await Promise.all([deps.roles.list(), deps.users.list()]);
  return json({ roles, admins: users.filter((u) => u.admin && !u.removedAt).length });
});

/** A new role. Only with permissions the caller has themselves. */
export const POST = route(async (req) => {
  const me = await requirePermission(req, "roles.manage");
  const input = parseRole(await readJson(req));
  if (!holdsAll(me, input.permissions)) throw new HttpError(403, "You can only give a role permissions you have yourself.");
  try {
    const role = await deps.roles.create(input, me.username);
    console.log(`${me.username} created the role ${role.name}`);
    return json({ role }, 201);
  } catch (e) {
    if (e instanceof RoleNameTaken) throw new HttpError(409, e.message);
    throw e;
  }
});
