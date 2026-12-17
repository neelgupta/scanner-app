import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";
import { MODULES, RoleError, RoleIn } from "@/lib/roles";

export const dynamic = "force-dynamic";

/** The Roles page: every role with its permissions and how many accounts have it, and the pages roles can cover. */
export const GET = route(async (req) => {
  await requirePerm(req, "roles", "view");
  return json({ roles: await deps.roles.list(), modules: MODULES });
});

/** Creates a role. */
export const POST = route(async (req) => {
  const { me } = await requirePerm(req, "roles", "create");
  const parsed = RoleIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Check the role's details.");
  try {
    const role = await deps.roles.create(parsed.data);
    console.log(`${me.username} created the role ${role.name}`);
    return json({ role }, 201);
  } catch (e) {
    if (e instanceof RoleError) throw new HttpError(409, e.message);
    throw e;
  }
});
