import { HttpError, deps, json, requirePermission, route } from "@/lib/http";

type Ctx = { params: Promise<{ id: string; key: string }> };

/** Removes a fixed file. */
export const DELETE = route(async (req, ctx: Ctx) => {
  await requirePermission(req, "email.manage");
  const { id, key } = await ctx.params;
  if (!(await deps.mailTemplates.removeFile(id, key))) throw new HttpError(404, "No such file.");
  return json({ ok: true });
});
