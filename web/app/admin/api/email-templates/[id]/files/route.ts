import { z } from "zod";
import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";
import { parse } from "@/lib/mailInput";

type Ctx = { params: Promise<{ id: string }> };

/** Files made for each email: the GST invoice PDF of the payment (for "Plan bought"). */
export const PATCH = route(async (req, ctx: Ctx) => {
  await requirePerm(req, "email", "edit", { allUsers: true });
  const s = parse(z.object({ attachInvoice: z.boolean() }), await readJson(req));
  if (!(await deps.mailTemplates.setFileSettings((await ctx.params).id, s))) throw new HttpError(404, "No such template.");
  return json({ ok: true });
});
