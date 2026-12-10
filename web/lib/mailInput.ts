/** What the admin panel's Email pages send to the API (checked here, with messages to show). */
import { z } from "zod";
import { HttpError } from "./http";

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

export const SmtpAccountIn = z.object({
  label: z.string().trim().min(1, "Enter a label.").max(100, "The label can be up to 100 characters."),
  fromName: z.string().trim().max(100).nullish(),
  fromEmail: z.string().trim().regex(EMAIL, "Enter the sender's email address."),
  smtpHost: z.string().trim().min(1, "Enter the SMTP host.").max(255),
  smtpPort: z.coerce.number().int("The port is a number, like 587 or 465.").min(1).max(65535),
  smtpUser: z.string().trim().max(255).nullish(),
  /** Blank on edit: keep the stored password. */
  smtpPass: z.string().max(500).nullish(),
});

/** Google mailboxes: only the label (and active, elsewhere) can change. */
export const GoogleAccountIn = z.object({ label: z.string().trim().min(1, "Enter a label.").max(100) });

export const ActiveIn = z.object({ active: z.boolean() });
export const PublishIn = z.object({ published: z.boolean() });

/** zod result → the data, or a 400 with the first problem. */
export function parse<T>(schema: z.ZodType<T>, body: unknown, fallback = "Invalid request."): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new HttpError(400, r.error.issues[0]?.message ?? fallback);
  return r.data;
}

/** Runs fn; a plain Error (a check that failed) becomes a 400 with its message. */
export function checked<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, (e as Error).message);
  }
}
