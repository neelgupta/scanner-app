import { HttpError, deps, json, requirePerm, route } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

/** A logged email as it was (failed ones: the full email, as it would be sent again). */
export const GET = route(async (req, ctx: Ctx) => {
  const { only } = await requirePerm(req, "email", "view");
  const p = await deps.mail.resendPreview((await ctx.params).id);
  if (!p || (only && p.log.username !== only.username)) throw new HttpError(404, "No such email.");
  return json(p);
});
