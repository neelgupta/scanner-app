import { validCardId } from "@/lib/cards";
import { HttpError, deps, json, requireStaff, route } from "@/lib/http";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Admin: one card with who it belongs to (admin → Cards → a card). */
export const GET = route(async (req, ctx: Ctx) => {
  await requireStaff(req);
  const { id } = await ctx.params;
  const card = validCardId(id) ? await deps.cards.getAny(id) : undefined;
  if (!card) throw new HttpError(404, "This card was not found.");
  return json({ card });
});
