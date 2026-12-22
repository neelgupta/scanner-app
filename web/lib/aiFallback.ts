/**
 * The same safety net for every AI feature (drafts, search, Ask Nitya) as for card scanning (lib/extract.ts): when
 * OpenAI is down, out of credit or misconfigured (a server-side error, status 500+), the work is retried once with
 * Gemini if a Gemini key is set. When that fails too, the user gets one plain message instead of a provider's
 * billing or key error; the real reasons are in the server log.
 */
import { config } from "./config";
import { requireReader } from "./extract";
import { ExtractionError } from "./extractCommon";
import { geminiJson } from "./geminiExtract";
import { openaiJson } from "./openaiExtract";

export const AI_UNAVAILABLE = "The AI isn't available right now. Please try again in a little while.";

/** Runs `primary`; if it fails on the server's side, runs `fallback` (Gemini). Both failing: AI_UNAVAILABLE. */
export async function withGeminiFallback<T>(primary: () => Promise<T>, fallback: () => Promise<T>, unavailable = AI_UNAVAILABLE): Promise<T> {
  try {
    return await primary();
  } catch (e) {
    if (!config.geminiApiKey || !(e instanceof ExtractionError) || e.status < 500) throw e;
    console.warn(`AI call failed (${e.message}); falling back to Gemini`);
    try {
      return await fallback();
    } catch (g) {
      console.warn(`Gemini fallback failed too: ${(g as Error).message}`);
      throw new ExtractionError(unavailable, 503);
    }
  }
}

/** One JSON answer from the configured AI (OpenAI, with Gemini as the backup; Gemini alone when that's all there is). */
export async function aiJson(o: {
  system: string;
  user: string;
  name: string;
  openaiSchema: unknown;
  geminiSchema: unknown;
}): Promise<string | undefined> {
  const gemini = () => geminiJson([{ text: o.user }], o.geminiSchema, o.system);
  if (requireReader() === "gemini") return gemini(); // Azure only reads text off photos; the rest is OpenAI there
  return withGeminiFallback(() => openaiJson(o.system, o.user, o.name, o.openaiSchema), gemini);
}
