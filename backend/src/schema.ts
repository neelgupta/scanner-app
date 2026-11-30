import { z } from "zod";

const text = () => z.string().nullable();

/** What the AI extracts from one card. Maps onto the sheet columns in columns.ts. */
export const CardData = z.object({
  name: text().describe("Person's full name (for an invitation: the hosts)"),
  designation: text().describe("Job title / role, e.g. Director, Sales Manager"),
  business: text().describe("Company / business / shop name"),
  address: text().describe("Street address, without city, state, country or zip code"),
  city: text(),
  state: text(),
  country: text(),
  zip_code: text().describe("PIN / ZIP / postal code"),
  website: text(),
  category: text().describe("Type of business or industry, e.g. Real Estate, Jewellery, IT Services, Doctor"),
  social_media: z.array(z.string()).describe("Social handles or profile links"),
  emails: z.array(z.string()),
  phones: z.array(z.string()).describe("Phone / mobile / WhatsApp numbers"),
  notes: text().describe("Anything useful with no column: other details, event date/venue for invitations"),
});
export type CardData = z.infer<typeof CardData>;

/** Lenient version for data coming back from the app or the AI: missing fields default to null / []. */
export const CardDataInput = CardData.partial().transform((d) => {
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(CardData.shape)) {
    const v = (d as Record<string, unknown>)[key];
    out[key] = v ?? (field instanceof z.ZodArray ? [] : null);
  }
  return out as CardData;
});

export const RecordIn = z.object({
  image_id: z.string().regex(/^[0-9a-f]{32}$/, "Invalid image_id").nullish(),
  fields: CardDataInput,
});
