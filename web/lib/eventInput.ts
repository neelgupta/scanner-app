/** Reading an event's name from a request body (routes in app/events). */
import { z } from "zod";
import { FIELD_TYPES, type FormField, MAX_EVENT_NAME } from "./events";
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

const Fields = z
  .array(z.object({ label: z.string().trim().min(1).max(80), type: z.enum(FIELD_TYPES), required: z.boolean() }))
  .min(1)
  .max(20);

/** A visitor form's questions in a request body: { fields: [{ label, type, required }] }. */
export function formFields(body: unknown): FormField[] {
  const r = Fields.safeParse((body as { fields?: unknown } | null)?.fields);
  if (!r.success) throw new HttpError(400, "Add 1 to 20 fields, each with a name of up to 80 characters.");
  return r.data;
}
