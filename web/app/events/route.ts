import { eventName, eventRename } from "@/lib/eventInput";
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

/** Renames an event: { name, to }. Merged with "to" if the user already has it. */
export const PATCH = route(async (req) => {
  const user = await requireUser(req);
  const { from, to } = eventRename(await readJson(req, 4 * 1024));
  await deps.events.rename(user.id, from, to);
  return json(await deps.events.list(user.id));
});

/** Takes an event out of the list: { name }. Cards saved under it keep it. */
export const DELETE = route(async (req) => {
  const user = await requireUser(req);
  await deps.events.remove(user.id, eventName(await readJson(req, 4 * 1024))!);
  return json(await deps.events.list(user.id));
});
