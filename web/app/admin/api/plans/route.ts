import { planView } from "@/lib/checkout";
import { HttpError, deps, json, readJson, requirePermission, route } from "@/lib/http";
import { PlanIn, planInError } from "@/lib/planInput";

/** Adds a plan. Active plans are offered in the app straight away. */
export const POST = route(async (req) => {
  const me = await requirePermission(req, "plans.manage");
  const parsed = PlanIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, planInError);
  const { description, ...rest } = parsed.data;
  const plan = await deps.billing.createPlan({ ...rest, ...(description ? { description } : {}) });
  console.log(`admin ${me.username} added plan ${plan.name}`);
  return json({ plan: planView(plan) }, 201);
});
