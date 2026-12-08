import { HttpError, deps, json, readJson, requireUser, route } from "@/lib/http";
import { parseTemplate } from "@/lib/emailInput";

type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f-]{36}$/i;

async function id(ctx: Ctx) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) throw new HttpError(404, "No such template.");
  return id;
}

export const PUT = route(async (req, ctx: Ctx) => {
  const user = await requireUser(req);
  const t = parseTemplate(await readJson(req, 64 * 1024));
  const templateId = await id(ctx);
  if (!(await deps.email.updateTemplate(user.id, templateId, t))) throw new HttpError(404, "No such template.");
  return json({ template: await deps.email.template(user.id, templateId) });
});

/** Deletes the template; its emails that haven't gone yet are cancelled. */
export const DELETE = route(async (req, ctx: Ctx) => {
  const user = await requireUser(req);
  if (!(await deps.email.deleteTemplate(user.id, await id(ctx)))) throw new HttpError(404, "No such template.");
  return json({ ok: true });
});
