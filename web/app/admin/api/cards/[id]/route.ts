import { validCardId } from "@/lib/cards";
import { HttpError, deps, json, requireUser, route } from "@/lib/http";
import { ownDataOnly } from "@/lib/permissions";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Admin: one card with who it belongs to (admin → Cards → a card). */
export const GET = route(async (req, ctx: Ctx) => {
  const me = await requireUser(req); // admins see everyone's; anyone else only their own (user portal)
  const { id } = await ctx.params;
  const card = validCardId(id) ? await deps.cards.getAny(id, ownDataOnly(me, req) ? me.id : undefined) : undefined;
  if (!card) throw new HttpError(404, "This card was not found.");
  return json({ card });
});
