import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";
import { ActiveIn, parse } from "@/lib/mailInput";

type Ctx = { params: Promise<{ id: string }> };

/** Turns a rule on or off (an inactive rule is ignored). */
export const PATCH = route(async (req, ctx: Ctx) => {
  await requirePerm(req, "email", "edit", { allUsers: true });
  const { active } = parse(ActiveIn, await readJson(req));
  if (!(await deps.mail.setRuleActive((await ctx.params).id, active))) throw new HttpError(404, "No such rule.");
  return json({ ok: true });
});
