import { MailboxUnreadable } from "@/lib/mailAccounts";
import { HttpError, deps, json, requirePerm, route } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

/** Test connection: logs in to the mail server, without sending anything. */
export const POST = route(async (req, ctx: Ctx) => {
  await requirePerm(req, "email", "edit", { allUsers: true });
  const a = await deps.mailAccounts.get((await ctx.params).id);
  if (!a) throw new HttpError(404, "No such mail account.");
  try {
    await deps.mailAccounts.test(a.id);
  } catch (e) {
    return json({ ok: false, error: (e as Error).message, reconnect: e instanceof MailboxUnreadable });
  }
  return json({ ok: true });
});
