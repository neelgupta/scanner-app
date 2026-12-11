import { HttpError, deps, json, readJson, requirePermission, route } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

export const PUT = route(async (req, ctx: Ctx) => {
  const me = await requirePermission(req, "email.manage");
  const { id } = await ctx.params;
  if (!(await deps.mail.updateRule(id, await readJson(req)))) throw new HttpError(404, "No such rule.");
  console.log(`admin ${me.username} edited email routing rule ${id}`);
  return json({ ok: true });
});

/** Without a rule, the category goes right away through the rotation. */
export const DELETE = route(async (req, ctx: Ctx) => {
  const me = await requirePermission(req, "email.manage");
  const { id } = await ctx.params;
  if (!(await deps.mail.deleteRule(id))) throw new HttpError(404, "No such rule.");
  console.log(`admin ${me.username} deleted email routing rule ${id}`);
  return json({ ok: true });
});
