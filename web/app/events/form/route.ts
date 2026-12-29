import { eventName, formFields } from "@/lib/eventInput";
import { deps, json, readJson, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Sets an event's visitor form (the event is added if new): { name, fields }. */
export const PUT = route(async (req) => {
  const user = await requireUser(req);
  const body = await readJson(req, 16 * 1024);
  await deps.events.setForm(user.id, eventName(body)!, formFields(body));
  return json(await deps.events.list(user.id));
});
