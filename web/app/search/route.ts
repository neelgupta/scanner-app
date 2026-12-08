import { withAiContext } from "@/lib/aiUsage";
import { HttpError, deps, json, limits, readJson, requireUser, route } from "@/lib/http";
import { SearchIn } from "@/lib/search";

/** Search in plain words: returns the search for the phone to run over the user's contacts. Nothing is stored. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  const parsed = SearchIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Type what you're looking for.");
  if (!limits.search(user.username)) throw new HttpError(429, "Too many AI searches this hour. Try again later.");
  const plan = await withAiContext(user, "search", () => deps.search(parsed.data));
  return json({ plan });
});
