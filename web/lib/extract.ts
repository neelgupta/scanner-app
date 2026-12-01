/**
 * Card photo in, structured fields out. Azure (Document Intelligence OCR + Azure OpenAI) when it is
 * configured, otherwise Google Gemini as a fallback (see cardReader in config.ts).
 */
import { extractWithAzure } from "./azureExtract";
import { cardReader, config, missingAzureSettings } from "./config";
import { ExtractionError } from "./extractCommon";
import { extractWithGemini } from "./geminiExtract";
import type { CardData } from "./schema";

export { ExtractionError } from "./extractCommon";

/** `back` is the optional photo of the card's other side. */
export async function extractCard(front: Buffer, back?: Buffer): Promise<CardData> {
  const reader = requireReader();
  return reader === "azure" ? extractWithAzure(front, back) : extractWithGemini(front, back);
}

/** The configured reader, or a clear error when neither Azure nor Gemini is set up. */
export function requireReader(): "azure" | "gemini" {
  const reader = cardReader();
  if (reader === "azure") {
    const missing = missingAzureSettings();
    if (missing.length) throw new ExtractionError(`Azure is not set up on the server (missing ${missing.join(", ")}).`, 500);
    return "azure";
  }
  if (reader === "gemini") {
    if (!config.geminiApiKey) throw new ExtractionError("GEMINI_API_KEY is not set in web/.env.", 500);
    return "gemini";
  }
  throw new ExtractionError(
    "No AI is set up on the server: fill in the AZURE_* settings (or GEMINI_API_KEY) in web/.env.",
    500,
  );
}
