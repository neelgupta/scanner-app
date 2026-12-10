import { deps, json, requireAdmin, route } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

/** Sends a failed email again, now. The new attempt is a new log row, linked to this one. */
export const POST = route(async (req, ctx: Ctx) => {
  const me = await requireAdmin(req);
  const log = await deps.mail.resend((await ctx.params).id, me.username);
  console.log(`admin ${me.username} resent email to ${log.to}: ${log.status}`);
  return json({ log });
});
