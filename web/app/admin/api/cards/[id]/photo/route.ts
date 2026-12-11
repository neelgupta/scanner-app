import { validCardId } from "@/lib/cards";
import { HttpError, deps, requireUser, route } from "@/lib/http";
import { ownDataOnly } from "@/lib/permissions";
import { thumbnail } from "@/lib/imaging";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Admin: a card's photo (JPEG), ?side=front (default) or back; ?thumb=1 for a small preview (the list). */
export const GET = route(async (req, ctx: Ctx) => {
  const me = await requireUser(req); // admins see everyone's; anyone else only their own (user portal)
  const { id } = await ctx.params;
  const side = new URL(req.url).searchParams.get("side") === "back" ? "back" : "front";
  const image = validCardId(id) ? await deps.cards.photoAny(id, side, ownDataOnly(me, req) ? me.id : undefined) : undefined;
  if (!image) throw new HttpError(404, "This photo was not found.");
  const body = new URL(req.url).searchParams.get("thumb") === "1" ? await thumbnail(image) : image;
  return new Response(new Uint8Array(body), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" },
  });
});
