import { validCardId } from "@/lib/cards";
import { HttpError, deps, mineOnly, requirePanel, route } from "@/lib/http";
import { thumbnail } from "@/lib/imaging";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Admin: a card's photo (JPEG), ?side=front (default) or back; ?thumb=1 for a small preview (the list). */
export const GET = route(async (req, ctx: Ctx) => {
  const only = mineOnly(await requirePanel(req));
  const { id } = await ctx.params;
  const side = new URL(req.url).searchParams.get("side") === "back" ? "back" : "front";
  // A non-admin may only see their own cards' photos.
  const owner = only && validCardId(id) ? (await deps.cards.getAny(id))?.username : undefined;
  const image = validCardId(id) && (!only || owner === only.username) ? await deps.cards.photoAny(id, side) : undefined;
  if (!image) throw new HttpError(404, "This photo was not found.");
  const body = new URL(req.url).searchParams.get("thumb") === "1" ? await thumbnail(image) : image;
  return new Response(new Uint8Array(body), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" },
  });
});
