import { HttpError, deps, json, requirePerm, route } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

/** Cancels a scheduled email that hasn't gone yet. */
export const DELETE = route(async (req, ctx: Ctx) => {
  const { me, only } = await requirePerm(req, "email", "delete");
  const { id } = await ctx.params;
  if (!(await deps.mail.cancelScheduled(id, only?.username))) throw new HttpError(404, "That email isn't waiting any more (it may have just been sent).");
  console.log(`admin ${me.username} cancelled scheduled email ${id}`);
  return json({ ok: true });
});
