import { withAiContext } from "@/lib/aiUsage";
import { DraftIn } from "@/lib/draft";
import { HttpError, deps, json, limits, readJson, requireUser, route } from "@/lib/http";

/** AI-drafted follow-up message for a contact. Nothing is stored. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  const parsed = DraftIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Invalid draft request.");
  if (!limits.draft(user.username)) throw new HttpError(429, "Draft limit reached for this hour. Try again later.");
  const draft = await withAiContext(user.username, "draft", () => deps.draft(parsed.data));
  await deps.stats.record(user.username, "draft");
  return json(draft);
});
