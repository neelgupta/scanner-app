/** Shared card-reading pieces: errors, extraction rules, result parsing. */
import { CardDataInput, type CardData } from "./schema.ts";

export class ExtractionError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

/** How to fill the fields. Sent to Azure OpenAI with the OCR text. */
export const CARD_RULES = `Rules:
- Only fill a field when the card shows it. Use null (or an empty list) rather than guessing,
  except category: infer the type of business from the card (e.g. Real Estate, Jewellery, Textiles,
  IT Services, Doctor, Restaurant, Wedding Invitation) even if it isn't written as such.
- Split the address: street/area in address; city, state, country and zip_code in their own fields.
  Fill country only if printed or clearly implied (e.g. an Indian state or +91 number means India).
- Phone numbers in E.164 (e.g. +919876543210) when the country is clear; otherwise as printed.
  List every number on the card in phones, main/mobile number first.
- The card may be in Hindi, Gujarati or another language, or mix scripts. Give values in English
  (transliterate names).
- For an invitation: name = the hosts, business = the event (e.g. "Wedding of Riya & Aman"),
  and put the event date, time and venue in notes.
- Use notes for anything else useful that has no field.`;

/** Lenient parse: missing fields become null / [] instead of failing the scan. */
export function parseCard(json: string | undefined | null): CardData {
  try {
    return CardDataInput.parse(JSON.parse(json ?? ""));
  } catch {
    throw new ExtractionError("The AI couldn't read this card. Try a clearer photo.", 422);
  }
}
