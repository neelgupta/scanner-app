/** Reading an event's name from a request body (routes in app/events). */
import { MAX_EVENT_NAME } from "./events";
import { HttpError } from "./http";

/** The event name in a request body, trimmed. With allowNone, { name: null } gives null ("No event"). */
export function eventName(body: unknown, allowNone = false): string | null {
  const raw = (body as { name?: unknown } | null)?.name;
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name) {
    if (allowNone && raw === null) return null;
    throw new HttpError(400, "Enter the event's name.");
  }
  if (name.length > MAX_EVENT_NAME) throw new HttpError(400, `An event's name can be up to ${MAX_EVENT_NAME} characters.`);
  return name;
}

/** A rename's names in a request body: { name, to }, both trimmed. */
export function eventRename(body: unknown): { from: string; to: string } {
  const from = eventName(body)!;
  const to = eventName({ name: (body as { to?: unknown } | null)?.to })!;
  return { from, to };
}
