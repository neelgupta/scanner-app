import { eventName } from "@/lib/eventInput";
import { deps, json, readJson, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** The user's events ("Saving to" in the app), most recently used first, and the current one. */
export const GET = route(async (req) => {
  const user = await requireUser(req);
  return json(await deps.events.list(user.id));
});

/** Adds an event, or marks it as just used: { name }. Doesn't change the current one. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  await deps.events.use(user.id, eventName(await readJson(req, 4 * 1024))!);
  return json(await deps.events.list(user.id));
});
