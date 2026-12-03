import { cardPage, decodeCard } from "@/lib/card";
import { HttpError, deps, publicOrigin, route } from "@/lib/http";
import { avatarUrl } from "@/lib/profile";

export const dynamic = "force-dynamic";

/**
 * Public "My card" page. The details are in the link itself (?d=…); nothing is stored. When the link names the
 * NoCard user, their current profile photo is shown (a removed user's isn't).
 */
export const GET = route(async (req) => {
  const d = new URL(req.url).searchParams.get("d");
  const card = decodeCard(d);
  if (!card) throw new HttpError(404, "This card link is incomplete or broken.");
  let photoUrl: string | null = null;
  if (card.u) {
    const user = await deps.users.find(card.u);
    const photo = user ? await deps.users.photo(user.username) : undefined;
    if (photo) photoUrl = avatarUrl(publicOrigin(req), user!.username, photo.v, deps.sessionSecret);
  }
  return new Response(cardPage(card, d!, photoUrl), {
    // Not cached: the photo (and this design) can change, and people should see the current one.
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
  });
});
