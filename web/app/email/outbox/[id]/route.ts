import { HttpError, deps, json, requireUser, route } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

/** Doesn't send this email (waiting, scheduled or failed). */
export const DELETE = route(async (req, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !(await deps.email.cancel(user.id, id))) throw new HttpError(404, "This email can't be cancelled.");
  return json({ ok: true });
});

/** The user sent it themselves from their phone's mail app: marks it sent. */
export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !(await deps.email.markSentByHand(user.id, id))) throw new HttpError(404, "No such email.");
  return json({ ok: true });
});
