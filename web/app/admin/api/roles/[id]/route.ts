import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";
import { RoleError, RoleIn } from "@/lib/roles";

type Ctx = { params: Promise<{ id: string }> };

/** Changes a role's name, description and/or permissions; its accounts get the new permissions right away. */
export const PATCH = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "roles", "edit");
  const { id } = await ctx.params;
  const parsed = RoleIn.partial().safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Check the role's details.");
  try {
    const role = await deps.roles.update(id, parsed.data);
    if (!role) throw new HttpError(404, "This role was not found.");
    console.log(`${me.username} edited the role ${role.name}`);
    return json({ role });
  } catch (e) {
    if (e instanceof RoleError) throw new HttpError(409, e.message);
    throw e;
  }
});

/** Deletes a role; its accounts go back to the default role. */
export const DELETE = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "roles", "delete");
  const { id } = await ctx.params;
  try {
    if (!(await deps.roles.remove(id))) throw new HttpError(404, "This role was not found.");
  } catch (e) {
    if (e instanceof RoleError) throw new HttpError(400, e.message);
    throw e;
  }
  console.log(`${me.username} deleted role ${id}`);
  return json({ ok: true });
});
