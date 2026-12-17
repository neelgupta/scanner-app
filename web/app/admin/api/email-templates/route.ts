import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";
import { checked } from "@/lib/mailInput";
import { TemplateIn, prepareTemplate } from "@/lib/mailTemplates";

export const dynamic = "force-dynamic";

/** Email → Templates: { published, custom (drafts) }. ?category= one or more, comma-separated. */
export const GET = route(async (req) => {
  await requirePerm(req, "email", "view", { allUsers: true });
  const cats = (new URL(req.url).searchParams.get("category") ?? "")
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
  return json(await deps.mailTemplates.list(cats));
});

/** A new template; it starts as a draft (drafts never send). */
export const POST = route(async (req) => {
  const { me } = await requirePerm(req, "email", "create", { allUsers: true });
  const parsed = TemplateIn.safeParse(await readJson(req, 1024 * 1024));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid template.");
  const t = await deps.mailTemplates.create(checked(() => prepareTemplate(parsed.data)), me.username);
  console.log(`admin ${me.username} added email template ${t.name}`);
  return json({ template: t }, 201);
});
