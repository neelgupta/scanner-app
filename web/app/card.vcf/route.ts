import { decodeCard, toVCard } from "@/lib/card";
import { HttpError, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** The "My card" contact as a .vcf file (Save contact). */
export const GET = route((req) => {
  const card = decodeCard(new URL(req.url).searchParams.get("d"));
  if (!card) throw new HttpError(404, "This card link is incomplete or broken.");
  const file = card.n.replace(/[^A-Za-z0-9 ._-]/g, "").trim() || "contact";
  return new Response(toVCard(card), {
    headers: { "Content-Type": "text/vcard; charset=utf-8", "Content-Disposition": `attachment; filename="${file}.vcf"` },
  });
});
