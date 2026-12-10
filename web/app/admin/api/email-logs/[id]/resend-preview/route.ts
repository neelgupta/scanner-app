import { HttpError, deps, json, requireAdmin, route } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

/** A logged email as it was (failed ones: the full email, as it would be sent again). */
export const GET = route(async (req, ctx: Ctx) => {
  await requireAdmin(req);
  const p = await deps.mail.resendPreview((await ctx.params).id);
  if (!p) throw new HttpError(404, "No such email.");
  return json(p);
});
