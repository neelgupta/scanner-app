import { z } from "zod";
import { HttpError, NOT_MANAGEABLE, deps, json, readJson, canManage, requirePermission, route } from "@/lib/http";

type Ctx = { params: Promise<{ username: string }> };

const ResetIn = z.object({ password: z.string().min(8).max(200).optional() });

/** New password (generated unless given). Signs the user out of every phone. */
export const POST = route(async (req, ctx: Ctx) => {
  const me = await requirePermission(req, "users.edit");
  const user = await deps.users.find(decodeURIComponent((await ctx.params).username));
  if (!user) throw new HttpError(404, "No such user.");
  if (!canManage(me, user)) throw new HttpError(403, NOT_MANAGEABLE);
  const parsed = ResetIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "A password must be at least 8 characters.");
  const pw = await deps.users.setPassword(user.username, { password: parsed.data.password, create: false });
  console.log(`admin ${me.username} reset the password of ${user.username}`);
  deps.mailTriggers.fire("password_reset", user.username, { extra: { new_password: pw }, sentBy: me.username });
  return json({ username: user.username, password: pw });
});
