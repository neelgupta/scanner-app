import { BillingError } from "@/lib/billing";
import { HttpError, deps, json, readJson, requirePermission, route } from "@/lib/http";
import { PlanPatch, planInError } from "@/lib/planInput";

type Ctx = { params: Promise<{ id: string }> };

async function target(ctx: Ctx) {
  const plan = await deps.billing.plan(decodeURIComponent((await ctx.params).id));
  if (!plan) throw new HttpError(404, "No such plan.");
  return plan;
}

/** Edits a plan, or shows/hides it in the app (active). Users already on it keep what they bought. */
export const PATCH = route(async (req, ctx: Ctx) => {
  const me = await requirePermission(req, "plans.manage");
  const plan = await target(ctx);
  const parsed = PlanPatch.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, planInError);
  const { description, ...rest } = parsed.data;
  const changes = description === undefined ? rest : { ...rest, description: description || undefined };
  await deps.billing.updatePlan(plan.id, changes);
  console.log(`admin ${me.username} edited plan ${plan.name}`);
  return json({ ok: true });
});

/** Deletes a plan nobody has bought yet. */
export const DELETE = route(async (req, ctx: Ctx) => {
  const me = await requirePermission(req, "plans.manage");
  const plan = await target(ctx);
  try {
    await deps.billing.deletePlan(plan.id);
  } catch (e) {
    if (e instanceof BillingError) throw new HttpError(409, e.message);
    throw e;
  }
  console.log(`admin ${me.username} deleted plan ${plan.name}`);
  return json({ ok: true });
});
