/** AI-drafted follow-up message (WhatsApp or email) for a contact, written by whichever AI reads cards. */
import { z } from "zod";
import { ExtractionError } from "./extractCommon";
import { requireReader } from "./extract";
import { geminiJson, toGeminiSchema } from "./geminiExtract";
import { openaiJson } from "./openaiExtract";

const short = (max: number) => z.string().trim().max(max).nullish();

export const DraftIn = z.object({
  channel: z.enum(["whatsapp", "email"]),
  sender: z.object({ name: short(100), company: short(150) }).default({}),
  contact: z.object({
    name: short(150),
    designation: short(150),
    business: short(200),
    category: short(100),
    event: short(150),
    scanned: short(40),
  }),
  note: short(1000),
  tags: z.array(z.string().trim().max(50)).max(20).default([]),
});
export type DraftIn = z.infer<typeof DraftIn>;

const Draft = z.object({
  subject: z.string().nullable().describe("Email subject line; null for WhatsApp"),
  message: z.string().describe("The message body, ready to send"),
});
export type Draft = z.infer<typeof Draft>;
const { $schema: _drop, ...DRAFT_SCHEMA } = z.toJSONSchema(Draft) as Record<string, unknown>;
const GEMINI_DRAFT_SCHEMA = toGeminiSchema(z.toJSONSchema(Draft));

const SYSTEM = `You write short, friendly business follow-up messages after meeting someone (usually at an event,
where their business card was scanned). Write as the sender, in first person, in plain English.
- WhatsApp: 2-4 sentences, no subject (null), no signature block, at most one emoji or none.
- Email: a clear subject line, a greeting, 3-6 sentences, and a short sign-off with the sender's name.
  Put a blank line (two newline characters) between the greeting, each paragraph and the sign-off.
- Use the conversation note and tags to make it specific (e.g. a quote they asked for, a product they liked).
- Mention where you met only if contact.event is given.
- Never invent facts, prices, dates or attachments that are not in the input. If there is no note, keep it general:
  nice meeting you, happy to help, suggest a short call.`;

export async function draftFollowUp(input: DraftIn): Promise<Draft> {
  // Azure only reads text off photos; drafts come from OpenAI there too.
  const text =
    requireReader() === "gemini"
      ? await geminiJson([{ text: JSON.stringify(input) }], GEMINI_DRAFT_SCHEMA, SYSTEM)
      : await openaiJson(SYSTEM, JSON.stringify(input), "follow_up", DRAFT_SCHEMA);
  try {
    const d = Draft.parse(JSON.parse(text ?? ""));
    return { subject: input.channel === "email" ? d.subject : null, message: d.message.trim() };
  } catch {
    throw new ExtractionError("The AI couldn't write a draft. Try again.", 502);
  }
}
