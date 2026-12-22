/**
 * OpenAI (api.openai.com, a normal OpenAI API key): the card photo goes straight to a vision model, which reads it
 * and returns the fields as strict JSON in one call. No separate OCR. Also writes the follow-up drafts.
 * Settings: OPENAI_API_KEY and optionally OPENAI_MODEL in web/.env.
 */
import { z } from "zod";
import { recordAi } from "./aiUsage";
import { config } from "./config";
import { CARD_RULES, ExtractionError, parseCard } from "./extractCommon";
import { CardData } from "./schema";

const TIMEOUT_MS = 45_000;

const PROMPT = `This is a photo of a card: usually a business card, sometimes an invitation or similar card.
If two photos are given, they are the front and the back of the same card.
Extract its details as JSON matching the schema.

${CARD_RULES}`;

/** Strict JSON schema for the card (the zod schema without its "$schema" header). */
const { $schema: _drop, ...CARD_SCHEMA } = z.toJSONSchema(CardData) as Record<string, unknown>;

type Content = string | ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string; detail: "high" } })[];

/** One chat call whose answer must match `schema`. Returns the JSON text. Logged in AI usage (tokens, photos, time). */
export async function openaiJson(system: string, user: Content, schemaName: string, schema: unknown): Promise<string | undefined> {
  const started = Date.now();
  const images = typeof user === "string" ? 0 : user.filter((p) => p.type === "image_url").length;
  try {
    const { text, model, inputTokens, cachedTokens, outputTokens } = await openaiCall(system, user, schemaName, schema);
    recordAi({ provider: "openai", model, images, inputTokens, cachedTokens, outputTokens, durationMs: Date.now() - started, ok: true });
    return text;
  } catch (e) {
    recordAi({ provider: "openai", model: config.openai.model, images, durationMs: Date.now() - started, ok: false, error: (e as Error).message });
    throw e;
  }
}

async function openaiCall(
  system: string,
  user: Content,
  schemaName: string,
  schema: unknown,
): Promise<{ text: string | undefined; model: string; inputTokens: number; cachedTokens: number; outputTokens: number }> {
  let res: Response;
  try {
    res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.openai.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.openai.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        response_format: { type: "json_schema", json_schema: { name: schemaName, strict: true, schema } },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ExtractionError("OpenAI didn't answer in time. Check the server's internet connection and try again.", 504);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.warn(`OpenAI error ${res.status}: ${body.slice(0, 500)}`);
    if (res.status === 401) throw new ExtractionError("The server's OpenAI key is invalid (check OPENAI_API_KEY).", 500);
    if (res.status === 404) throw new ExtractionError(`OpenAI model "${config.openai.model}" was not found (check OPENAI_MODEL).`, 500);
    if (res.status === 429)
      throw new ExtractionError(
        /quota|billing/i.test(body) ? "The server's OpenAI account is out of credit." : "The AI service is busy. Try again in a minute.",
        503,
      );
    if (res.status >= 500) throw new ExtractionError("The AI service is very busy right now. Try again in a minute.", 503);
    throw new ExtractionError(`The AI service returned an error (${res.status}).`, 502);
  }
  const body = (await res.json()) as {
    model?: string;
    usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
    choices?: { message?: { content?: string | null; refusal?: string | null } }[];
  };
  const message = body.choices?.[0]?.message;
  if (message?.refusal) throw new ExtractionError("The AI declined to read this.", 422);
  return {
    text: message?.content ?? undefined,
    model: body.model ?? config.openai.model,
    inputTokens: body.usage?.prompt_tokens ?? 0,
    cachedTokens: body.usage?.prompt_tokens_details?.cached_tokens ?? 0,
    outputTokens: body.usage?.completion_tokens ?? 0,
  };
}

/** Reads the front (and the back, when given) and returns one set of fields for the card. */
export async function extractWithOpenAI(front: Buffer, back?: Buffer): Promise<CardData> {
  const image = (b: Buffer) => ({ type: "image_url" as const, image_url: { url: `data:image/jpeg;base64,${b.toString("base64")}`, detail: "high" as const } });
  return parseCard(await openaiJson(PROMPT, [image(front), ...(back ? [image(back)] : [])], "card", CARD_SCHEMA));
}
