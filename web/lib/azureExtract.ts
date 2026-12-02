/**
 * Azure Document Intelligence (OCR, model prebuilt-read) reads the text off the card photo, then OpenAI
 * (OPENAI_API_KEY) gets that text AND the photo: the text for exact spelling, the photo for what OCR can't read
 * (logos, stylised letters) and for which line is which.
 * Settings: AZURE_DOCINTEL_* and OPENAI_API_KEY in web/.env (see .env.example).
 */
import { z } from "zod";
import { config } from "./config";
import { CARD_RULES, ExtractionError, parseCard } from "./extractCommon";
import { recordAi } from "./aiUsage";
import { openaiJson } from "./openaiExtract";
import { CardData } from "./schema";

const OCR_TIMEOUT_MS = 30_000;
const POLL_EVERY_MS = 800;

const PROMPT = `You get a photo of a card (usually a business card, sometimes an invitation or similar card) and the
text read from it by OCR. If there are two photos, they are the front and the back of the same card.
- Use the OCR text for the exact spelling of names, numbers, emails and addresses. Don't change them from the photo.
- Use the photo for anything the OCR missed (a logo, a stylised letter or a brand mark that is part of the business
  name) and to see which line is the person, the job title and the company.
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
    return new ExtractionError(`The server's ${service} key is invalid (check ${setting}).`, 500);
  if (res.status === 404)
    return new ExtractionError(`${service} endpoint, model or deployment not found (check ${setting}).`, 500);
  if (res.status === 429) return new ExtractionError("The AI quota is used up for now. Try again in a minute.", 503);
  if (res.status >= 500) return new ExtractionError(`${service} is busy right now. Try again in a minute.`, 503);
  return new ExtractionError(`${service} returned an error (${res.status}).`, 502);
}

/** Step 1: OCR. Starts the analysis, then polls until the text is ready. */
/** Step 1: Document Intelligence reads the text off one photo. Logged in AI usage (pages, time, errors). */
export async function readText(jpeg: Buffer): Promise<string> {
  const started = Date.now();
  try {
    const { text, pages } = await readTextOnce(jpeg);
    recordAi({ provider: "azure-ocr", model: config.azure.docIntel.model, pages, durationMs: Date.now() - started, ok: true });
    return text;
  } catch (e) {
    recordAi({
      provider: "azure-ocr",
      model: config.azure.docIntel.model,
      durationMs: Date.now() - started,
      ok: false,
      error: (e as Error).message,
    });
    throw e;
  }
}

async function readTextOnce(jpeg: Buffer): Promise<{ text: string; pages: number }> {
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
    const body = (await res.json()) as {
      status?: string;
      analyzeResult?: { content?: string; pages?: unknown[] };
      error?: { message?: string };
    };
    if (body.status === "succeeded")
      return { text: body.analyzeResult?.content?.trim() ?? "", pages: body.analyzeResult?.pages?.length || 1 };
    if (body.status === "failed") {
      console.warn(`${service} analysis failed: ${body.error?.message ?? "no details"}`);
      throw new ExtractionError("Couldn't read the text on this photo. Try a clearer photo.", 422);
    }
  }
  throw new ExtractionError(`${service} didn't finish in time. Try again.`, 504);
}

/** Step 2: OpenAI sorts the OCR text into the card fields, looking at the photos too. */
export async function sortFields(text: string, photos: Buffer[]): Promise<CardData> {
  const image = (b: Buffer) => ({ type: "image_url" as const, image_url: { url: `data:image/jpeg;base64,${b.toString("base64")}`, detail: "high" as const } });
  return parseCard(await openaiJson(PROMPT, [{ type: "text", text: `OCR TEXT:\n${text}` }, ...photos.map(image)], "card", CARD_SCHEMA));
}

/** Reads the front (and the back, when given) and returns one set of fields for the card. */
export async function extractWithAzure(front: Buffer, back?: Buffer): Promise<CardData> {
  const [frontText, backText] = await Promise.all([readText(front), back ? readText(back) : Promise.resolve("")]);
  if (!frontText && !backText) throw new ExtractionError("No text found on this photo. Try a clearer photo of the card.", 422);
  const text = backText ? `FRONT SIDE:\n${frontText}\n\nBACK SIDE:\n${backText}` : frontText;
  return sortFields(text, back ? [front, back] : [front]);
}
