/** Card photo in, structured fields out: Azure Document Intelligence (OCR) + Azure OpenAI. */
import { extractWithAzure } from "./azureExtract.ts";
import { missingAzureSettings } from "./config.ts";
import { ExtractionError } from "./extractCommon.ts";
import type { CardData } from "./schema.ts";

export { ExtractionError } from "./extractCommon.ts";

/** `back` is the optional photo of the card's other side. */
export async function extractCard(front: Buffer, back?: Buffer): Promise<CardData> {
  requireAzure();
  return extractWithAzure(front, back);
}

/** Throws a clear error when the server's Azure settings are incomplete. */
export function requireAzure() {
  const missing = missingAzureSettings();
  if (missing.length) throw new ExtractionError(`Azure is not set up on the server (missing ${missing.join(", ")}).`, 500);
}
