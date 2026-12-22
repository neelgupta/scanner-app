import { PUSH_VARIABLES, PushTemplateError } from "@/lib/pushTemplates";
import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Notification templates, and the variables they may use. */
export const GET = route(async (req) => {
  await requirePerm(req, "users", "view");
  return json({ templates: await deps.pushTemplates.list(), variables: PUSH_VARIABLES, enabled: deps.push.enabled });
});

export const POST = route(async (req) => {
  const { me } = await requirePerm(req, "users", "edit");
  try {
    return json(await deps.pushTemplates.create(await readJson(req), me.username), 201);
  } catch (e) {
    if (e instanceof PushTemplateError) throw new HttpError(e.status, e.message);
    throw e;
  }
});
