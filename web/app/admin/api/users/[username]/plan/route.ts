import { z } from "zod";
import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";

type Ctx = { params: Promise<{ username: string }> };

async function target(ctx: Ctx) {
  const user = await deps.users.find(decodeURIComponent((await ctx.params).username));
  if (!user) throw new HttpError(404, "No such user.");
  if (user.admin) throw new HttpError(400, "Admins don't need a plan.");
  return user;
}

const GiveIn = z.object({ planId: z.string().min(1).max(64) });

/** Gives a user a plan without online payment (e.g. paid by bank transfer, or a trial). Adds to a running plan. */
export const POST = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "plans", "edit");
  const user = await target(ctx);
  const parsed = GiveIn.safeParse(await readJson(req));
  const plan = parsed.success ? await deps.billing.plan(parsed.data.planId) : undefined;
  if (!plan) throw new HttpError(400, "Choose a plan.");
  await deps.billing.activate(user.username, plan.id, "admin");
  console.log(`admin ${me.username} gave ${user.username} the ${plan.name} plan`);
  const status = await deps.billing.status(user.username);
  deps.mailTriggers.fire("plan_given", user.username, { referenceDate: status.expiresAt, sentBy: me.username });
  return json({ plan: status });
});

const UnlimitedIn = z.object({ unlimited: z.boolean() });

/**
 * Makes the user an unlimited account (scanning never runs out; the app and the legal pages show them nothing about
 * plans or payments), or a normal account again.
 */
export const PATCH = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "plans", "edit");
  const user = await target(ctx);
  const parsed = UnlimitedIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Invalid request.");
  await deps.billing.setUnlimited(user.username, parsed.data.unlimited);
  console.log(`admin ${me.username} made ${user.username} ${parsed.data.unlimited ? "an unlimited" : "a normal"} account`);
  return json({ plan: await deps.billing.status(user.username) });
});

/** Ends the user's plan now. Payments already made aren't refunded here (do that in Razorpay). */
export const DELETE = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "plans", "edit");
  const user = await target(ctx);
  if (!(await deps.billing.endPlan(user.username))) throw new HttpError(400, "This user has no plan.");
  console.log(`admin ${me.username} ended ${user.username}'s plan`);
  return json({ plan: await deps.billing.status(user.username) });
});
