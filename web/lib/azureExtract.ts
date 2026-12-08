/**
 * Azure Document Intelligence (OCR, model prebuilt-read) reads the text off the card photo while OpenAI reads the
 * photo itself; OpenAI's phones, emails and website are then checked against the OCR text (see extractWithAzure).
 * sortFields (OCR text + photo to OpenAI) is the fallback when OpenAI's own reading fails.
 * Settings: AZURE_DOCINTEL_* and OPENAI_API_KEY in web/.env (see .env.example).
 */
import sharp from "sharp";
import { z } from "zod";
import { config } from "./config";
import { CARD_RULES, ExtractionError, parseCard } from "./extractCommon";
import { recordAi } from "./aiUsage";
import { checkAgainstOcr, needsOcrText, normalizeOcrText } from "./ocrCheck";
import { extractWithOpenAI, openaiJson } from "./openaiExtract";
import { CardData } from "./schema";

const OCR_TIMEOUT_MS = 30_000;
/** When to ask whether the text is ready: soon after starting (a card usually takes ~1–2 s), then often. */
const FIRST_POLL_MS = 600;
const POLL_EVERY_MS = 300;
/** The photo OpenAI sees here: the OCR already gives the exact text, the photo is only for layout and logos. */
const SORT_PHOTO_EDGE = 1024;

const PROMPT = `You get a photo of a card (usually a business card, sometimes an invitation or similar card) and the
text read from it by OCR. If there are two photos, they are the front and the back of the same card.
- Use the OCR text for the exact spelling of names, numbers, emails and addresses. Don't change them from the photo.
- Every value must be in English (Latin letters). Text in another script (Arabic, Hindi…) is translated or
  transliterated, never copied: "ميشيل أونيل" is "Michelle O'Neil", "واشنطن العاصمة" is "Washington", "DC".
- Except: OCR of right-to-left text (Arabic) can split, merge or reorder a number's digit groups. When a number in the
  OCR text looks broken (stray single digits, too many or too few digits), read that number from the photo. Never
  leave out a phone number the card shows.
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
      // The JPEG itself, not base64 in JSON: a third less to upload.
      headers: { "Ocp-Apim-Subscription-Key": key, "Content-Type": "application/octet-stream" },
      body: new Uint8Array(jpeg),
    },
    OCR_TIMEOUT_MS,
    service,
  );
  if (start.status !== 202) throw await azureError(start, service, setting);
  const resultUrl = start.headers.get("operation-location");
  if (!resultUrl) throw new ExtractionError(`${service} gave no result address.`, 502);

  let wait = FIRST_POLL_MS;
  while (Date.now() - started < OCR_TIMEOUT_MS) {
    await sleep(wait);
    wait = POLL_EVERY_MS;
    const res = await call(resultUrl, { headers: { "Ocp-Apim-Subscription-Key": key } }, 15_000, service);
    // Asked too often (the free F0 tier allows about one request a second): the text is still being read, so wait
    // as long as Azure says and ask again, rather than giving up on the OCR.
    if (res.status === 429) {
      wait = Math.min(5000, Math.max(1000, Number(res.headers.get("retry-after")) * 1000 || 1000));
      await res.body?.cancel();
      continue;
    }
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
export async function sortFields(text: string, photos: Buffer[], fullPhoto = false): Promise<CardData> {
  // A smaller copy of the photo: far fewer image tokens, so a faster answer; the spelling comes from the OCR text.
  // Cards in another script get the full photo: the AI may have to read a number the OCR garbled from it.
  const small = fullPhoto
    ? photos
    : await Promise.all(
        photos.map((b) =>
          sharp(b).resize(SORT_PHOTO_EDGE, SORT_PHOTO_EDGE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer(),
        ),
      );
  const image = (b: Buffer) => ({ type: "image_url" as const, image_url: { url: `data:image/jpeg;base64,${b.toString("base64")}`, detail: "high" as const } });
  return parseCard(await openaiJson(PROMPT, [{ type: "text", text: `OCR TEXT:\n${text}` }, ...small.map(image)], "card", CARD_SCHEMA));
}

/**
 * Reads the front (and the back, when given) and returns one set of fields for the card.
 *
 * Two readings run at the same time: OpenAI reads the photo itself, and Azure copies the printed text. The phones,
 * emails and website OpenAI read are then checked against Azure's text (lib/ocrCheck.ts), so a slipped digit is
 * corrected. That takes as long as the slower of the two, instead of both one after the other.
 * If Azure fails, OpenAI's reading is used unchecked; if OpenAI fails, its text is sorted from Azure's (the old way).
 *
 * Cards printed mostly in another script (Arabic, Hindi, Gujarati…) or with that script's digits are the exception:
 * the AI misreads those from the photo (wrong digits, made-up streets), while the OCR reads them well. For them the AI
 * is given the OCR text, with the digits made 0-9, and reads the card from that (a second or two slower).
 */
export async function extractWithAzure(front: Buffer, back?: Buffer): Promise<CardData> {
  const ocr = Promise.all([readText(front), back ? readText(back) : Promise.resolve("")]);
  const vision = extractWithOpenAI(front, back);
  vision.catch(() => {}); // unused for cards in another script (below); otherwise its failure is handled when awaited
  // The OCR usually finishes first; the photo-only reading keeps running meanwhile.
  const o = await ocr.then(
    (v) => ({ status: "fulfilled" as const, value: v }),
    (e: unknown) => ({ status: "rejected" as const, reason: e }),
  );
  const raw = o.status === "fulfilled" ? (o.value[1] ? `FRONT SIDE:\n${o.value[0]}\n\nBACK SIDE:\n${o.value[1]}` : o.value[0]) : "";
  const text = normalizeOcrText(raw);

  if (text && needsOcrText(raw)) {
    console.log("Card in another script: reading it from the OCR text");
    const { card, fixed } = checkAgainstOcr(await sortFields(text, back ? [front, back] : [front], true), text);
    if (fixed.length) console.log(`OCR check corrected: ${fixed.join("; ")}`);
    return card;
  }

  const [ai] = await Promise.allSettled([vision]);
  if (ai.status === "fulfilled") {
    if (!text) {
      if (o.status === "rejected") console.warn(`OCR failed, using the AI's reading unchecked: ${(o.reason as Error).message}`);
      return ai.value;
    }
    const { card, fixed } = checkAgainstOcr(ai.value, text);
    if (fixed.length) console.log(`OCR check corrected: ${fixed.join("; ")}`);
    return card;
  }
  if (!text) throw ai.reason;
  console.warn(`AI reading failed, sorting the OCR text instead: ${(ai.reason as Error).message}`);
  return sortFields(text, back ? [front, back] : [front]);
}
