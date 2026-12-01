export const dynamic = "force-dynamic";

/** Public: lets the app (and you) check the server is up. */
export function GET() {
  return Response.json({ ok: true });
}
