import { deps } from "@/lib/http";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; n: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A button in a template email (no login: the person who got the email opens it). Counts the click for the sender's
 * report and sends the person on to the button's link.
 */
export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  const { id, n } = await ctx.params;
  let to: string | null = null;
  if (UUID.test(id) && /^\d$/.test(n)) {
    try {
      to = await deps.email.recordClick(id, Number(n), req.headers.get("user-agent") ?? "");
    } catch (e) {
      console.warn(`Email click ${id}/${n}: ${(e as Error).message}`);
    }
  }
  if (!to)
    return new Response("This link isn't available any more.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  return new Response(null, { status: 302, headers: { Location: to, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
