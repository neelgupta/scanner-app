import { HttpError, deps, json, requirePerm, route } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

/** Sends a failed email again, now. The new attempt is a new log row, linked to this one. */
export const POST = route(async (req, ctx: Ctx) => {
  const { me, only } = await requirePerm(req, "email", "edit");
  const { id } = await ctx.params;
  if (only && (await deps.mail.logOwner(id))?.username !== only.username) throw new HttpError(404, "No such email.");
  const log = await deps.mail.resend(id, me.username);
  console.log(`admin ${me.username} resent email to ${log.to}: ${log.status}`);
  return json({ log });
});
