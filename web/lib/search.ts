/**
 * Search in plain words ("cards from Turkey", "CEOs in solar I met last week"): the AI turns the sentence into a
 * search the phone runs over the user's contacts. Only the sentence (and the user's event and tag names) goes to the
 * AI, never the contacts themselves, so it costs the same however many cards there are.
 */
import { z } from "zod";
import { ExtractionError } from "./extractCommon";
import { requireReader } from "./extract";
import { geminiJson, toGeminiSchema } from "./geminiExtract";
import { openaiJson } from "./openaiExtract";

/** The Sheet columns a search can look in. */
const FIELDS = [
  "Name", "Designation", "Business", "Address", "City", "State", "Country", "Zip Code", "Website", "Category",
  "Social Media", "Notes", "Email1", "Email2", "Contact1", "Contact2", "Contact3", "Event", "Tags", "Status",
  "Conversation Note",
] as const;

export const SearchIn = z.object({
  q: z.string().trim().min(1).max(300),
  /** The user's events and tags, so "people from the solar expo" finds the event's real name. */
  events: z.array(z.string().trim().max(150)).max(100).default([]),
  tags: z.array(z.string().trim().max(50)).max(100).default([]),
  /** The phone's date (YYYY-MM-DD), for "last week", "yesterday"… */
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export type SearchIn = z.infer<typeof SearchIn>;

const Plan = z.object({
  groups: z
    .array(
      z.object({
        fields: z.array(z.enum(FIELDS)).describe("Columns to look in. Empty: any column."),
        any: z.array(z.string()).describe("Alternatives: the group matches when any one of these appears."),
      }),
    )
    .describe("A card must match every group."),
  hotOnly: z.boolean().describe("Only hot leads: true only when the user asks for hot leads."),
  from: z.string().nullable().describe("Saved on or after this date (YYYY-MM-DD), or null."),
  to: z.string().nullable().describe("Saved on or before this date (YYYY-MM-DD), or null."),
  label: z.string().describe("What is shown, in a few words, e.g. 'Cards from Turkey'."),
});
export type SearchPlan = z.infer<typeof Plan>;
const { $schema: _drop, ...PLAN_SCHEMA } = z.toJSONSchema(Plan) as Record<string, unknown>;
const GEMINI_PLAN_SCHEMA = toGeminiSchema(z.toJSONSchema(Plan));

const SYSTEM = `You turn a search typed by a user of a business-card app into a search over their saved contacts.
Each contact has these columns: ${FIELDS.join(", ")}. Contact1-3 are phone numbers with country code (e.g. +90 532...).
Status is New, Contacted, Hot, Follow-up, Won or Lost. Tags and Event are the user's own labels.

Make one group per thing the user asks for; a contact must match every group. In each group list every word that
could appear on such a card: synonyms, abbreviations, spellings in other languages, and for places the country's
other names, its main cities and its phone code. Examples:
- "from Turkey": fields Country, City, State, Address, Contact1, Contact2, Contact3; any: Turkey, Türkiye, Turkiye,
  Istanbul, İstanbul, Ankara, Izmir, Bursa, Antalya, +90.
- "Middle East": the countries (UAE, United Arab Emirates, Saudi Arabia, KSA, Qatar, Oman, Kuwait, Bahrain…), their
  main cities and their phone codes (+971, +966, +974, +968, +965, +973…).
- "CEOs" / "decision makers": fields Designation; any: CEO, Chief Executive, Founder, Co-founder, Managing Director,
  MD, Director, President, Owner, Proprietor, Partner…
- "solar companies": fields Business, Category, Website, Notes, Designation; any: solar, photovoltaic, PV,
  renewable, sun, energy.
- "gmail users": fields Email1, Email2; any: @gmail.com.
- "hot leads", "hot", "best leads": hotOnly true (no group). Otherwise hotOnly is false: never guess it. "met last week", "this month": from/to dates (today is given).
- An event or tag the user names: use its exact name from the lists given (fields Event or Tags).
Ignore filler words (card, cards, contacts, people, show, find, me, from, in, who, with, all). Leave out words two
letters or shorter unless they are phone codes like +90. Never return a group with no words.
label: a few words saying what is shown, in the user's language.`;

export async function planSearch(input: SearchIn): Promise<SearchPlan> {
  const user = JSON.stringify({
    search: input.q,
    today: input.today ?? new Date().toISOString().slice(0, 10),
    events: input.events,
    tags: input.tags,
  });
  const text =
    requireReader() === "gemini"
      ? await geminiJson([{ text: user }], GEMINI_PLAN_SCHEMA, SYSTEM)
      : await openaiJson(SYSTEM, user, "contact_search", PLAN_SCHEMA);
  try {
    const p = Plan.parse(JSON.parse(text ?? ""));
    const date = (d: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);
    return {
      groups: p.groups
        .map((g) => ({ fields: g.fields, any: [...new Set(g.any.map((w) => w.trim()).filter((w) => w.length > 0))] }))
        .filter((g) => g.any.length > 0),
      // Only when asked for: the AI sometimes adds it on its own.
      hotOnly: p.hotOnly && /\b(hot|best|top|priority|warm)\b/i.test(input.q),
      from: date(p.from),
      to: date(p.to),
      label: p.label.trim() || input.q,
    };
  } catch {
    throw new ExtractionError("The AI couldn't understand that search. Try other words.", 502);
  }
}
