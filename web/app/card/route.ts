import { cardPage, decodeCard } from "@/lib/card";
import { HttpError, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Public "My card" page. The details are in the link itself (?d=…); nothing is stored. */
export const GET = route((req) => {
  const d = new URL(req.url).searchParams.get("d");
  const card = decodeCard(d);
  if (!card) throw new HttpError(404, "This card link is incomplete or broken.");
  return new Response(cardPage(card, d!), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" },
  });
});
