import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";
import { checked } from "@/lib/mailInput";
import { TemplateIn, prepareTemplate } from "@/lib/mailTemplates";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function target(ctx: Ctx) {
  const t = await deps.mailTemplates.get((await ctx.params).id);
  if (!t) throw new HttpError(404, "No such template.");
  return t;
}

export const GET = route(async (req, ctx: Ctx) => {
  await requirePerm(req, "email", "view", { allUsers: true });
  return json({ template: await target(ctx) });
});

/** Saves the template; the body is built again from the blocks. */
export const PUT = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "email", "edit", { allUsers: true });
  const current = await target(ctx);
  const parsed = TemplateIn.safeParse(await readJson(req, 1024 * 1024));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid template.");
  const t = await deps.mailTemplates.update(current.id, checked(() => prepareTemplate(parsed.data)));
  console.log(`admin ${me.username} edited email template ${current.name}`);
  return json({ template: t });
});

export const DELETE = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "email", "delete", { allUsers: true });
  const t = await target(ctx);
  await deps.mailTemplates.delete(t.id);
  console.log(`admin ${me.username} deleted email template ${t.name}`);
  return json({ ok: true });
});
