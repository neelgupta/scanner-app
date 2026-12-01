/**
 * Azure: Document Intelligence (OCR, model prebuilt-read) reads the text off the card photo,
 * then an Azure OpenAI deployment sorts that text into the card fields.
 * Settings: the AZURE_* values in backend/.env (see .env.example).
 */
import { z } from "zod";
import { config } from "./config.ts";
import { CARD_RULES, ExtractionError, parseCard } from "./extractCommon.ts";
import { CardData } from "./schema.ts";

const OCR_TIMEOUT_MS = 30_000;
const AI_TIMEOUT_MS = 40_000;
const POLL_EVERY_MS = 800;

const PROMPT = `Below is the text read (by OCR) from a photo of a card: usually a business card, sometimes
an invitation or similar card. OCR may split lines oddly or misread a character; use common sense.
Extract the card's details as JSON matching the schema.

${CARD_RULES}`;

/** Azure OpenAI strict JSON schema: the zod schema without the "$schema" header. */
const { $schema: _drop, ...CARD_SCHEMA } = z.toJSONSchema(CardData) as Record<string, unknown>;

const trimSlash = (u: string) => u.replace(/\/+$/, "");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(url: string, init: RequestInit, timeoutMs: number, service: string): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new ExtractionError(`${service} didn't answer in time. Check the server's internet connection and try again.`, 504);
  }
}

/** Turns an Azure HTTP error into a message for the app (details go to the server log). */
async function azureError(res: Response, service: string, setting: string): Promise<ExtractionError> {
  const body = await res.text().catch(() => "");
  console.warn(`${service} error ${res.status}: ${body.slice(0, 500)}`);
  if (res.status === 401 || res.status === 403)
    return new ExtractionError(`The backend's ${service} key is invalid (check ${setting}).`, 500);
  if (res.status === 404)
    return new ExtractionError(`${service} endpoint, model or deployment not found (check ${setting}).`, 500);
  if (res.status === 429) return new ExtractionError("The AI quota is used up for now. Try again in a minute.", 503);
  if (res.status >= 500) return new ExtractionError(`${service} is busy right now. Try again in a minute.`, 503);
  return new ExtractionError(`${service} returned an error (${res.status}).`, 502);
}

/** Step 1: OCR. Starts the analysis, then polls until the text is ready. */
export async function readText(jpeg: Buffer): Promise<string> {
  const { endpoint, key, model, apiVersion } = config.azure.docIntel;
  const service = "Azure Document Intelligence";
  const setting = "AZURE_DOCINTEL_ENDPOINT / AZURE_DOCINTEL_KEY";
  const started = Date.now();

  const start = await call(
    `${trimSlash(endpoint)}/documentintelligence/documentModels/${encodeURIComponent(model)}:analyze?api-version=${apiVersion}`,
    {
      method: "POST",
      headers: { "Ocp-Apim-Subscription-Key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ base64Source: jpeg.toString("base64") }),
    },
    OCR_TIMEOUT_MS,
    service,
  );
  if (start.status !== 202) throw await azureError(start, service, setting);
  const resultUrl = start.headers.get("operation-location");
  if (!resultUrl) throw new ExtractionError(`${service} gave no result address.`, 502);

  while (Date.now() - started < OCR_TIMEOUT_MS) {
    await sleep(POLL_EVERY_MS);
    const res = await call(resultUrl, { headers: { "Ocp-Apim-Subscription-Key": key } }, 15_000, service);
    if (!res.ok) throw await azureError(res, service, setting);
    const body = (await res.json()) as { status?: string; analyzeResult?: { content?: string }; error?: { message?: string } };
    if (body.status === "succeeded") return body.analyzeResult?.content?.trim() ?? "";
    if (body.status === "failed") {
      console.warn(`${service} analysis failed: ${body.error?.message ?? "no details"}`);
      throw new ExtractionError("Couldn't read the text on this photo. Try a clearer photo.", 422);
    }
  }
  throw new ExtractionError(`${service} didn't finish in time. Try again.`, 504);
}

/** One Azure OpenAI chat call whose answer must match `schema` (strict JSON). Returns the JSON text. */
export async function chatJson(system: string, user: string, schemaName: string, schema: unknown): Promise<string | undefined> {
  const { endpoint, key, deployment, apiVersion } = config.azure.openai;
  const service = "Azure OpenAI";
  const setting = "AZURE_OPENAI_ENDPOINT / AZURE_OPENAI_KEY / AZURE_OPENAI_DEPLOYMENT";

  const res = await call(
    `${trimSlash(endpoint)}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${apiVersion}`,
    {
      method: "POST",
      headers: { "api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        response_format: { type: "json_schema", json_schema: { name: schemaName, strict: true, schema } },
      }),
    },
    AI_TIMEOUT_MS,
    service,
  );
  if (!res.ok) throw await azureError(res, service, setting);
  const body = (await res.json()) as {
    choices?: { finish_reason?: string; message?: { content?: string | null; refusal?: string | null } }[];
  };
  const choice = body.choices?.[0];
  if (choice?.finish_reason === "content_filter" || choice?.message?.refusal)
    throw new ExtractionError("The AI declined to answer this request.", 422);
  return choice?.message?.content ?? undefined;
}

/** Step 2: Azure OpenAI sorts the OCR text into the card fields. */
export async function sortFields(text: string): Promise<CardData> {
  return parseCard(await chatJson(PROMPT, text, "card", CARD_SCHEMA));
}

/** Reads the front (and the back, when given) and returns one set of fields for the card. */
export async function extractWithAzure(front: Buffer, back?: Buffer): Promise<CardData> {
  const [frontText, backText] = await Promise.all([readText(front), back ? readText(back) : Promise.resolve("")]);
  if (!frontText && !backText) throw new ExtractionError("No text found on this photo. Try a clearer photo of the card.", 422);
  const text = backText ? `FRONT SIDE:\n${frontText}\n\nBACK SIDE:\n${backText}` : frontText;
  return sortFields(text);
}
