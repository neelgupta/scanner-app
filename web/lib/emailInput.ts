/** Checks a template the app sends (new or changed). */
import { z } from "zod";
import { MAX_BUTTONS, type TemplateIn } from "./email";
import { HttpError } from "./http";

/** A button's link: http(s), mailto: or tel:; "example.com/x" becomes https://example.com/x. */
const ButtonUrl = z
  .string()
  .trim()
  .min(1, "Add the link each button opens.")
  .max(2000, "A button's link is too long.")
  .transform((u) => (/^[a-z][a-z0-9+.-]*:/i.test(u) ? u : `https://${u}`))
  .refine((u) => {
    try {
      const url = new URL(u);
      return ["http:", "https:"].includes(url.protocol) ? url.hostname.includes(".") : ["mailto:", "tel:"].includes(url.protocol);
    } catch {
      return false;
    }
  }, "A button's link isn't a web address (https://…), mailto: or tel:.");

/** What the app sends for a template (new or changed). */
const TemplateBody = z
  .object({
    title: z.string().trim().min(1, "Give the template a title.").max(80, "Keep the title under 80 characters."),
    subject: z.string().trim().min(1, "Write the email's subject.").max(200, "Keep the subject under 200 characters."),
    body: z.string().trim().min(1, "Write the email.").max(20_000, "The email is too long."),
    active: z.boolean(),
    event: z.string().trim().max(100).nullable().transform((e) => e || null),
    mode: z.enum(["auto", "scheduled", "manual"]),
    sendTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose the time to send.")
      .nullable(),
    tz: z.string().max(64).default("Asia/Kolkata"),
    buttons: z
      .array(
        z.object({
          label: z.string().trim().min(1, "Write what each button says.").max(40, "Keep button text under 40 characters."),
          url: ButtonUrl,
        }),
      )
      .max(MAX_BUTTONS, `Up to ${MAX_BUTTONS} buttons.`)
      .optional(),
  })
  .refine((t) => t.mode !== "scheduled" || !!t.sendTime, { message: "Choose the time to send.", path: ["sendTime"] })
  .transform((t): TemplateIn => ({ ...t, sendTime: t.mode === "scheduled" ? t.sendTime : null }));

export function parseTemplate(raw: unknown): TemplateIn {
  const parsed = TemplateBody.safeParse(raw);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Check the template.");
  return parsed.data;
}
