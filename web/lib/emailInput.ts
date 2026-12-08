/** Checks a template the app sends (new or changed). */
import { z } from "zod";
import type { TemplateIn } from "./email";
import { HttpError } from "./http";

/** What the app sends for a template (new or changed). */
const TemplateBody = z
  .object({
    title: z.string().trim().min(1, "Give the template a title.").max(80, "Keep the title under 80 characters."),
    subject: z.string().trim().min(1, "Write the email's subject.").max(200, "Keep the subject under 200 characters."),
    body: z.string().trim().min(1, "Write the email.").max(20_000, "The email is too long."),
    active: z.boolean(),
    event: z.string().trim().max(100).nullable().transform((e) => e || null),
    mode: z.enum(["auto", "scheduled"]),
    sendTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose the time to send.")
      .nullable(),
    tz: z.string().max(64).default("Asia/Kolkata"),
  })
  .refine((t) => t.mode === "auto" || !!t.sendTime, { message: "Choose the time to send.", path: ["sendTime"] })
  .transform((t): TemplateIn => ({ ...t, sendTime: t.mode === "scheduled" ? t.sendTime : null }));

export function parseTemplate(raw: unknown): TemplateIn {
  const parsed = TemplateBody.safeParse(raw);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Check the template.");
  return parsed.data;
}
