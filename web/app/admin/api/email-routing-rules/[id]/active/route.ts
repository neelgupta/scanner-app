import { HttpError, deps, json, readJson, requirePermission, route } from "@/lib/http";
import { ActiveIn, parse } from "@/lib/mailInput";

type Ctx = { params: Promise<{ id: string }> };

/** Turns a rule on or off (an inactive rule is ignored). */
export const PATCH = route(async (req, ctx: Ctx) => {
  await requirePermission(req, "email.manage");
  const { active } = parse(ActiveIn, await readJson(req));
  if (!(await deps.mail.setRuleActive((await ctx.params).id, active))) throw new HttpError(404, "No such rule.");
  return json({ ok: true });
});
