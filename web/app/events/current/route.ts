import { eventName } from "@/lib/eventInput";
import { deps, json, readJson, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Sets the event new cards are saved under: { name } (added if new), or { name: null } for "No event". */
export const PUT = route(async (req) => {
  const user = await requireUser(req);
  await deps.events.setCurrent(user.id, eventName(await readJson(req, 4 * 1024), true));
  return json(await deps.events.list(user.id));
});
