/**
 * A scanned card as a Sheet row (column → text), the same way the app builds it (mobile/lib/records.dart
 * buildRecord), so cards the server stores look like the rows in users' Google Sheets.
 */
import type { CardData } from "./schema";

const MAX_EMAILS = 2;
const MAX_CONTACTS = 3;

const clean = (v: unknown): string | null => {
  const s = v == null ? "" : String(v).trim();
  return s ? s : null;
};
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(clean).filter((s): s is string => !!s) : []);

/** "2026-12-03 14:05" in India time (the app writes the phone's local time; users are in India). */
export function sheetTimestamp(d = new Date()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

export function scanRecord(f: CardData, now = new Date()): Record<string, string | null> {
  const emails = list(f.emails);
  const phones = list(f.phones);
  const notes = [
    clean(f.notes),
    emails.length > MAX_EMAILS ? `More emails: ${emails.slice(MAX_EMAILS).join(", ")}` : null,
    phones.length > MAX_CONTACTS ? `More contacts: ${phones.slice(MAX_CONTACTS).join(", ")}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  const social = list(f.social_media).join("; ");
  return {
    Date: sheetTimestamp(now),
    Name: clean(f.name),
    Designation: clean(f.designation),
    Business: clean(f.business),
    Address: clean(f.address),
    City: clean(f.city),
    State: clean(f.state),
    Country: clean(f.country),
    "Zip Code": clean(f.zip_code),
    Website: clean(f.website),
    Category: clean(f.category),
    "Social Media": social || null,
    Notes: notes || null,
    Email1: emails[0] ?? null,
    Email2: emails[1] ?? null,
    Contact1: phones[0] ?? null,
    Contact2: phones[1] ?? null,
    Contact3: phones[2] ?? null,
    Status: "New",
  };
}
