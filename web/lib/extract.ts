/**
 * Card photo in, structured fields out: Azure Document Intelligence OCR + OpenAI, OpenAI alone (photo straight to the
 * model) or Google Gemini, whichever is configured (see cardReader in config.ts).
 */
import { extractWithAzure } from "./azureExtract";
import { type Reader, cardReader, config, missingAzureSettings } from "./config";
import { ExtractionError } from "./extractCommon";
import { extractWithGemini } from "./geminiExtract";
import { extractWithOpenAI } from "./openaiExtract";
import type { CardData } from "./schema";

export { ExtractionError } from "./extractCommon";

/** `back` is the optional photo of the card's other side. */
export async function extractCard(front: Buffer, back?: Buffer): Promise<CardData> {
  const reader = requireReader();
  if (reader === "gemini") return extractWithGemini(front, back);
  try {
    return reader === "azure" ? await extractWithAzure(front, back) : await extractWithOpenAI(front, back);
  } catch (e) {
    // The primary reader is down, out of credit or misconfigured (not "this photo is unreadable"): try Gemini.
    if (!config.geminiApiKey || !(e instanceof ExtractionError) || e.status < 500) throw e;
    console.warn(`Card reader "${reader}" failed (${e.message}); falling back to Gemini`);
    try {
      return await extractWithGemini(front, back);
    } catch (g) {
      console.warn(`Gemini fallback failed too: ${(g as Error).message}`);
      // Both readers are down: the user can't fix billing or keys, so say it's temporary (the details are in the log above).
      throw new ExtractionError("Card reading isn't available right now. Please try again in a little while.", 503);
    }
  }
}

/** The configured reader, or a clear error when none is set up. */
export function requireReader(): Reader {
  const reader = cardReader();
  if (reader === "azure") {
    const missing = missingAzureSettings();
    if (missing.length) throw new ExtractionError(`Azure card reading is not set up on the server (missing ${missing.join(", ")}).`, 500);
    return "azure";
  }
  if (reader === "openai") {
    if (!config.openai.apiKey) throw new ExtractionError("The OpenAI API key isn't set (admin panel → Settings → API keys).", 500);
    return "openai";
  }
  if (reader === "gemini") {
    if (!config.geminiApiKey) throw new ExtractionError("The Gemini API key isn't set (admin panel → Settings → API keys).", 500);
    return "gemini";
  }
  throw new ExtractionError(
    "No AI is set up on the server: add an OpenAI or Gemini API key in the admin panel (Settings → API keys).",
    500,
  );
}
