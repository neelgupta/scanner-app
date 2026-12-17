import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";
import { PublishIn, parse } from "@/lib/mailInput";

type Ctx = { params: Promise<{ id: string }> };

/** Publish (live: automatic emails use the newest published one of the category) or back to draft. */
export const PATCH = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "email", "edit", { allUsers: true });
  const { id } = await ctx.params;
  const { published } = parse(PublishIn, await readJson(req));
  if (!(await deps.mailTemplates.setPublished(id, published))) throw new HttpError(404, "No such template.");
  console.log(`admin ${me.username} ${published ? "published" : "unpublished"} email template ${id}`);
  return json({ ok: true });
});
