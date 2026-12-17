import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";
import { ActiveIn, parse } from "@/lib/mailInput";

type Ctx = { params: Promise<{ id: string }> };

/** Turns a mailbox on or off. Only active mailboxes send. */
export const PATCH = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "email", "edit", { allUsers: true });
  const { id } = await ctx.params;
  const { active } = parse(ActiveIn, await readJson(req));
  if (!(await deps.mailAccounts.setActive(id, active))) throw new HttpError(404, "No such mail account.");
  console.log(`admin ${me.username} turned mail account ${id} ${active ? "on" : "off"}`);
  return json({ ok: true });
});
