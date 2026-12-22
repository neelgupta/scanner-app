import { PushTemplateError } from "@/lib/pushTemplates";
import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const PUT = route(async (req, ctx: { params: Promise<{ id: string }> }) => {
  await requirePerm(req, "users", "edit");
  const { id } = await ctx.params;
  try {
    const t = await deps.pushTemplates.update(id, await readJson(req));
    if (!t) throw new HttpError(404, "No such template.");
    return json(t);
  } catch (e) {
    if (e instanceof PushTemplateError) throw new HttpError(e.status, e.message);
    throw e;
  }
});

export const DELETE = route(async (req, ctx: { params: Promise<{ id: string }> }) => {
  await requirePerm(req, "users", "edit");
  const { id } = await ctx.params;
  if (!(await deps.pushTemplates.remove(id))) throw new HttpError(404, "No such template.");
  return json({ ok: true });
});
