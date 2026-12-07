/** Shared card-reading pieces: errors, extraction rules, result parsing. */
import { CardDataInput, type CardData } from "./schema";

export class ExtractionError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

/** How to fill the fields. Sent to the AI with every card. */
export const CARD_RULES = `Rules:
- Only fill a field when the card shows it. Use null (or an empty list) rather than guessing,
  except category: infer the type of business from the card (e.g. Real Estate, Jewellery, Textiles,
  IT Services, Doctor, Restaurant, Wedding Invitation) even if it isn't written as such.
- business: almost every business card shows a company, shop or brand name, often the largest text, or the name in
  or beside the logo. Fill it whenever one is shown, even if it's stylised or only in the logo. When the logo is hard
  to read, the website or email domain usually spells the same name (securehomesolutions.in → "Secure Home
  Solutions"): use it to read the logo, but not for gmail.com-style addresses.
  business = the company or brand name as shown (including a letter that is part of the logo), never a slogan
  or tagline such as "Since 2017" or "Smart Technologies Supporting You!". A side printed in Hindi or another
  language often spells the brand name: use it to confirm.
- Split the address: street/area in address; city, state, country and zip_code in their own fields.
  Copy the zip code exactly as printed, even if it looks wrong.
  Fill country only if printed or clearly implied (e.g. an Indian state or +91 number means India).
- Phone numbers in E.164 (e.g. +919876543210) when the country is clear; otherwise as printed.
  List every number on the card in phones, main/mobile number first.
- The card may be in Hindi, Gujarati, Arabic or another language, or mix scripts. Give values in English
  (transliterate names).
- Digits may be printed in the card's own script (Arabic ٠١٢٣٤٥٦٧٨٩, Hindi ०१२३४५६७८९, Gujarati ૦૧૨૩૪૫૬૭૮૯):
  convert them to 0-9 digit by digit, never guess. In Arabic text a phone number's groups can appear right to left
  ("٥٣١٨-٩٥٦-٢٠٢-١+" is +1 202 956 5318).
- Give an address written in another script as it would be written in English, not word by word: a transliterated
  English name goes back to that name (Arabic "كاي ستريت، نورث وست" is "K Street NW", "جناح" is Suite,
  "واشنطن العاصمة" is Washington, DC). Don't invent a street, city or zip code the card doesn't show.
- An international prefix before the country code means "+": 011 (dialled from the US) or 00, so "011-966-53-735-2783"
  is +966537352783. A "(0)" after the country code isn't dialled: "+966 (0)53 735 2783" is +966537352783. Keep the
  country code printed on the number, even if the address is in another country.
- City and state: in "Ridge Street, Rome, New York 13440" the city is Rome and the state New York; never use the state
  as the city. A transliterated place name is the real place (Arabic روم is Rome, not "Room").
- Phone labels: Arabic مكتب = office, نقال / جوال / موبايل = mobile, فاكس = fax; Hindi मोबाइल / मो. = mobile.
  List the mobile first, and leave out fax numbers' label but keep the number.
- For an invitation: name = the hosts, business = the event (e.g. "Wedding of Riya & Aman"),
  and put the event date, time and venue in notes.
- category = the type of business in 1-4 words, judged from what it sells or does (e.g. "CCTV & Security Systems"),
  not a slogan.
- social_media = only social profiles or handles (LinkedIn, Instagram, Facebook, X, YouTube...). Never emails,
  phone numbers or websites.
- notes = anything useful that has no field, in one or two short sentences: e.g. the main products or services.
  Don't repeat what is already in another field (address, phones, slogan).`;

/** Lenient parse: missing fields become null / [] instead of failing the scan. */
export function parseCard(json: string | undefined | null): CardData {
  try {
    return CardDataInput.parse(JSON.parse(json ?? ""));
  } catch {
    throw new ExtractionError("The AI couldn't read this card. Try a clearer photo.", 422);
  }
}
