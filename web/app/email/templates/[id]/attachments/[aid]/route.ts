import { HttpError, deps, json, requireUser, route } from "@/lib/http";

type Ctx = { params: Promise<{ id: string; aid: string }> };

export const DELETE = route(async (req, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id, aid } = await ctx.params;
  const ok = /^[0-9a-f-]{36}$/i.test(id) && /^[0-9a-f-]{36}$/i.test(aid) && (await deps.email.removeAttachment(user.id, id, aid));
  if (!ok) throw new HttpError(404, "No such file.");
  return json({ ok: true });
});
