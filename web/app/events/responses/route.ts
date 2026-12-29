import { eventName } from "@/lib/eventInput";
import { deps, json, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** What visitors sent through the form of one of the user's events: ?name=… */
export const GET = route(async (req) => {
  const user = await requireUser(req);
  const name = eventName({ name: new URL(req.url).searchParams.get("name") })!;
  return json({ responses: await deps.events.responses(user.id, name) });
});
