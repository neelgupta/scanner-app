import { validCardId } from "@/lib/cards";
import { HttpError, deps, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** A saved card's photo (JPEG): ?side=front (default) or back. */
export const GET = route(async (req, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const side = new URL(req.url).searchParams.get("side") === "back" ? "back" : "front";
  const image = validCardId(id) ? await deps.cards.photo(user.id, id, side) : undefined;
  if (!image) throw new HttpError(404, "This photo was not found.");
  return new Response(new Uint8Array(image), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=31536000, immutable" },
  });
});
