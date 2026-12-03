import { deps } from "@/lib/http";
import { verifyAvatar } from "@/lib/profile";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ username: string }> };

/**
 * A user's profile photo (JPEG), from a signed link made by the server (/me, login, the admin users list).
 * The link changes when the photo does, so it can be cached for a long time.
 */
export async function GET(req: Request, ctx: Ctx) {
  const username = decodeURIComponent((await ctx.params).username);
  const q = new URL(req.url).searchParams;
  if (!verifyAvatar(username, q.get("v"), q.get("sig"), deps.sessionSecret)) return new Response("Not found", { status: 404 });
  const photo = await deps.users.photo(username);
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(photo.image), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Robots-Tag": "noindex",
    },
  });
}
