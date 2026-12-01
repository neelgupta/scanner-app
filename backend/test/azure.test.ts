import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractWithAzure } from "../src/azureExtract.ts";
import { cardReader, config } from "../src/config.ts";
import { ExtractionError } from "../src/extractCommon.ts";

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;
let handler: Handler;
const calls: { url: string; init: RequestInit }[] = [];

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const OCR_TEXT = "Asha Patel\nDirector\nAcme Textiles\n+91 98765 43210\nasha@acme.in\nSurat, Gujarat 395007";
const FIELDS = {
  name: "Asha Patel", designation: "Director", business: "Acme Textiles", address: null, city: "Surat",
  state: "Gujarat", country: "India", zip_code: "395007", website: null, category: "Textiles",
  social_media: [], emails: ["asha@acme.in"], phones: ["+919876543210"], notes: null,
};

/** A working Azure: OCR job that is "running" once, then succeeds; chat returns FIELDS. */
function happyAzure(): Handler {
  let polls = 0;
  return (url, init) => {
    if (url.includes(":analyze")) return new Response(null, { status: 202, headers: { "operation-location": "https://ocr.test/result/1" } });
    if (url === "https://ocr.test/result/1")
      return json(++polls < 2 ? { status: "running" } : { status: "succeeded", analyzeResult: { content: OCR_TEXT } });
    if (url.includes("/chat/completions"))
      return json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(FIELDS) } }] });
    return json({ error: "unexpected " + url + " " + init.method }, 500);
  };
}

beforeEach(() => {
  calls.length = 0;
  config.azure.docIntel.endpoint = "https://ocr.test/";
  config.azure.docIntel.key = "ocr-key";
  config.azure.openai.endpoint = "https://ai.test";
  config.azure.openai.key = "ai-key";
  config.azure.openai.deployment = "card-extractor";
  handler = happyAzure();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("Azure card reading", () => {
  it("reads the text with Document Intelligence, then sorts it with Azure OpenAI", async () => {
    const card = await extractWithAzure(Buffer.from([1, 2, 3]));
    expect(card).toEqual(FIELDS);

    const [analyze] = calls;
    expect(analyze.url).toBe(
      "https://ocr.test/documentintelligence/documentModels/prebuilt-read:analyze?api-version=2024-11-30",
    );
    expect((analyze.init.headers as Record<string, string>)["Ocp-Apim-Subscription-Key"]).toBe("ocr-key");
    expect(JSON.parse(analyze.init.body as string)).toEqual({ base64Source: Buffer.from([1, 2, 3]).toString("base64") });

    const chat = calls.at(-1)!;
    expect(chat.url).toBe("https://ai.test/openai/deployments/card-extractor/chat/completions?api-version=2024-10-21");
    expect((chat.init.headers as Record<string, string>)["api-key"]).toBe("ai-key");
    const body = JSON.parse(chat.init.body as string);
    expect(body.messages[1].content).toBe(OCR_TEXT);
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.response_format.json_schema.schema.$schema).toBeUndefined();
    expect(body.response_format.json_schema.schema.required).toContain("category");
  });

  it("fills missing fields with null / [] when the AI leaves some out", async () => {
    const base = happyAzure();
    handler = (url, init) =>
      url.includes("/chat/completions")
        ? json({ choices: [{ finish_reason: "stop", message: { content: '{"name":"Only Name"}' } }] })
        : base(url, init);
    const card = await extractWithAzure(Buffer.from([1]));
    expect(card.name).toBe("Only Name");
    expect(card.phones).toEqual([]);
    expect(card.city).toBeNull();
  });

  it("explains a wrong Document Intelligence key", async () => {
    handler = () => json({ error: { code: "401" } }, 401);
    await expect(extractWithAzure(Buffer.from([1]))).rejects.toMatchObject({
      status: 500,
      message: expect.stringContaining("AZURE_DOCINTEL_KEY"),
    });
  });

  it("explains a wrong OpenAI deployment name", async () => {
    const base = happyAzure();
    handler = (url, init) => (url.includes("/chat/completions") ? json({ error: { code: "DeploymentNotFound" } }, 404) : base(url, init));
    await expect(extractWithAzure(Buffer.from([1]))).rejects.toMatchObject({
      status: 500,
      message: expect.stringContaining("AZURE_OPENAI_DEPLOYMENT"),
    });
  });

  it("asks for a clearer photo when no text is found", async () => {
    handler = (url) =>
      url.includes(":analyze")
        ? new Response(null, { status: 202, headers: { "operation-location": "https://ocr.test/result/1" } })
        : json({ status: "succeeded", analyzeResult: { content: "  " } });
    const err = await extractWithAzure(Buffer.from([1])).catch((e) => e);
    expect(err).toBeInstanceOf(ExtractionError);
    expect(err.status).toBe(422);
  });

  it("reports a busy service as try-again-later", async () => {
    const base = happyAzure();
    handler = (url, init) => (url.includes("/chat/completions") ? json({}, 429) : base(url, init));
    await expect(extractWithAzure(Buffer.from([1]))).rejects.toMatchObject({ status: 503 });
  });

  it("reports content-filtered cards", async () => {
    const base = happyAzure();
    handler = (url, init) =>
      url.includes("/chat/completions") ? json({ choices: [{ finish_reason: "content_filter", message: { content: null } }] }) : base(url, init);
    await expect(extractWithAzure(Buffer.from([1]))).rejects.toMatchObject({ status: 422 });
  });
});

describe("Azure back side and drafts", () => {
  it("reads both sides and sends them together", async () => {
    let n = 0;
    handler = (url, init) => {
      if (url.includes(":analyze"))
        return new Response(null, { status: 202, headers: { "operation-location": `https://ocr.test/result/${++n}` } });
      if (url === "https://ocr.test/result/1") return json({ status: "succeeded", analyzeResult: { content: "Front text" } });
      if (url === "https://ocr.test/result/2") return json({ status: "succeeded", analyzeResult: { content: "Back text" } });
      return happyAzure()(url, init);
    };
    await extractWithAzure(Buffer.from([1]), Buffer.from([2]));
    const chat = JSON.parse(calls.at(-1)!.init.body as string);
    expect(chat.messages[1].content).toBe("FRONT SIDE:\nFront text\n\nBACK SIDE:\nBack text");
  });

  it("drafts a follow-up with a strict schema; WhatsApp has no subject", async () => {
    const { draftFollowUp } = await import("../src/draft.ts");
    handler = () =>
      json({ choices: [{ finish_reason: "stop", message: { content: '{"subject":"x","message":" Hi Amit "}' } }] });
    const d = await draftFollowUp({ channel: "whatsapp", sender: {}, contact: { name: "Amit" }, tags: [] });
    expect(d).toEqual({ subject: null, message: "Hi Amit" });
    const body = JSON.parse(calls.at(-1)!.init.body as string);
    expect(body.response_format.json_schema.name).toBe("follow_up");
    expect(JSON.parse(body.messages[1].content).contact.name).toBe("Amit");
  });
});

describe("choosing the card reader", () => {
  it("uses Azure when fully set up, Gemini as the fallback, and explains when neither is", async () => {
    const { RESPONSE_SCHEMA } = await import("../src/geminiExtract.ts");
    const { extractCard } = await import("../src/extract.ts");
    expect(cardReader()).toBe("azure");
    config.azure.openai.deployment = "";
    config.geminiApiKey = "test-key";
    expect(cardReader()).toBe("gemini");
    config.geminiApiKey = "";
    expect(cardReader()).toBe("none");
    await expect(extractCard(Buffer.from([1]))).rejects.toMatchObject({ message: expect.stringContaining("No AI is set up") });
    // Gemini gets nullable fields as anyOf and no $schema header.
    const s = RESPONSE_SCHEMA as { properties: Record<string, { anyOf?: unknown }>; $schema?: string };
    expect(s.$schema).toBeUndefined();
    expect(s.properties.name.anyOf).toEqual([{ type: "string" }, { type: "null" }]);
  });
});
