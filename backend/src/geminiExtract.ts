/**
 * Google Gemini, the fallback reader used while Azure isn't configured: reads the card photo(s)
 * directly and returns structured fields; also writes follow-up drafts.
 */
import { ApiError, GoogleGenAI, type Part } from "@google/genai";
import { z } from "zod";
import { config } from "./config.ts";
import { CARD_RULES, ExtractionError, parseCard } from "./extractCommon.ts";
import { CardData } from "./schema.ts";

const PROMPT = `This is a photo of a card: usually a business card, sometimes an invitation or similar card.
If two photos are given, they are the front and the back of the same card.
Extract its details as JSON matching the schema.

${CARD_RULES}`;

/**
 * Gemini accepts a subset of JSON Schema: drop the "$schema" header zod adds, and rewrite
 * nullable fields from `type: ["string", "null"]` to the explicitly supported `anyOf` form.
 */
export function toGeminiSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toGeminiSchema);
  if (!node || typeof node !== "object") return node;
  const { $schema: _drop, ...rest } = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rest)) out[k] = toGeminiSchema(v);
  if (Array.isArray(out.type)) {
    const { type, ...others } = out;
    return { ...others, anyOf: (type as string[]).map((t) => ({ type: t })) };
  }
  return out;
}

export const RESPONSE_SCHEMA = toGeminiSchema(z.toJSONSchema(CardData));

let client: GoogleGenAI | undefined;
function getClient(): GoogleGenAI {
  if (!config.geminiApiKey) throw new ExtractionError("GEMINI_API_KEY is not set in backend/.env.", 500);
  // JSON-schema output (responseJsonSchema) is only available on v1beta; v1 rejects it with a 400.
  return (client ??= new GoogleGenAI({ apiKey: config.geminiApiKey, apiVersion: "v1beta" }));
}

/** Per-model time limit. Kept short so all fallbacks finish before the app (90 s) gives up. */
const ATTEMPT_TIMEOUT_MS = 30_000;
const TOTAL_BUDGET_MS = 75_000;

/** Overloaded, rate-limited, timed out or flaky: worth trying the next model. */
function isTransient(e: unknown): boolean {
  if (e instanceof ApiError) return e.status === 429 || e.status >= 500;
  return true; // network error / timeout
}

function toExtractionError(e: unknown, model: string): ExtractionError {
  if (e instanceof ApiError) {
    if (e.status === 400 && /api key/i.test(e.message)) return new ExtractionError("The backend's Gemini API key is invalid.", 500);
    if (e.status === 401 || e.status === 403)
      return new ExtractionError("The backend's Gemini API key is invalid or not allowed to use this model.", 500);
    if (e.status === 404) return new ExtractionError(`Gemini model "${model}" was not found. Check GEMINI_MODEL.`, 500);
    if (e.status === 429) return new ExtractionError("The AI quota is used up for now. Try again in a minute.", 503);
    if (e.status >= 500) return new ExtractionError("The AI service is very busy right now. Try again in a minute.", 503);
    return new ExtractionError(`The AI service returned an error (${e.status}).`, 502);
  }
  return new ExtractionError("The AI service didn't answer in time. Check the server's internet connection and try again.", 504);
}

/** One Gemini call with JSON-schema output, trying each configured model in turn. Returns the JSON text. */
export async function geminiJson(parts: Part[], schema: unknown, system?: string): Promise<string | undefined> {
  const ai = getClient();
  const started = Date.now();
  let response;
  let lastError: unknown;
  let lastModel = config.geminiModels[0];

  for (const model of config.geminiModels) {
    const remaining = TOTAL_BUDGET_MS - (Date.now() - started);
    if (remaining < 5_000) break;
    lastModel = model;
    try {
      response = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts }],
        config: {
          ...(system ? { systemInstruction: system } : {}),
          responseMimeType: "application/json",
          responseJsonSchema: schema,
          httpOptions: { timeout: Math.min(ATTEMPT_TIMEOUT_MS, remaining), retryOptions: { attempts: 1 } },
        },
      });
      break;
    } catch (e) {
      lastError = e;
      const status = e instanceof ApiError ? e.status : "timeout/network";
      console.warn(`Gemini model ${model} failed (${status})${isTransient(e) ? ", trying next model" : ""}`);
      if (!isTransient(e)) throw toExtractionError(e, model);
    }
  }
  if (!response) throw toExtractionError(lastError, lastModel);

  if (response.promptFeedback?.blockReason) throw new ExtractionError("The AI declined to read this.", 422);
  const finish = response.candidates?.[0]?.finishReason;
  if (finish === "SAFETY" || finish === "PROHIBITED_CONTENT") throw new ExtractionError("The AI declined to read this.", 422);
  return response.text;
}

export async function extractWithGemini(front: Buffer, back?: Buffer): Promise<CardData> {
  const image = (b: Buffer): Part => ({ inlineData: { mimeType: "image/jpeg", data: b.toString("base64") } });
  return parseCard(await geminiJson([image(front), ...(back ? [image(back)] : []), { text: PROMPT }], RESPONSE_SCHEMA));
}
