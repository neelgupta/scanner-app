import { z } from "zod";
import { config } from "@/lib/config";
import { HttpError, deps, json, readJson, requireAdmin, route, syncApiKeys } from "@/lib/http";

export const dynamic = "force-dynamic";

const TestIn = z.object({ service: z.enum(["razorpay", "openai", "gemini", "azure"]) });

/** Tries the saved key for one service with a harmless read (lists models / payments): ok, or the service's reason. */
export const POST = route(async (req) => {
  await requireAdmin(req);
  const parsed = TestIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Choose a service to test.");
  await syncApiKeys(true);
  return json(await test(parsed.data.service));
});

type Result = { ok: boolean; message: string };

async function get(url: string, headers: Record<string, string>): Promise<{ status: number; body: Record<string, any> } | string> {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  } catch (e) {
    return `Couldn't reach the service: ${(e as Error).message}`;
  }
}

const reason = (b: Record<string, any>, status: number) =>
  String(b.error?.message ?? b.error?.description ?? b.error?.innererror?.message ?? b.message ?? `error ${status}`);

async function test(service: "razorpay" | "openai" | "gemini" | "azure"): Promise<Result> {
  if (service === "razorpay") return deps.payments.check();

  if (service === "openai") {
    if (!config.openai.apiKey) return { ok: false, message: "Add the OpenAI API key first." };
    // Looks up the chosen model: checks the key and that this account can use the model.
    const model = config.openai.model;
    const r = await get(`https://api.openai.com/v1/models/${encodeURIComponent(model)}`, { Authorization: `Bearer ${config.openai.apiKey}` });
    if (typeof r === "string") return { ok: false, message: r };
    if (r.status === 200) return { ok: true, message: `Connected. Cards are read with ${model}.` };
    if (r.status === 404) return { ok: false, message: `The key works, but the model "${model}" wasn't found for this account. Check the model name.` };
    return { ok: false, message: `OpenAI: ${reason(r.body, r.status)}` };
  }

  if (service === "gemini") {
    if (!config.geminiApiKey) return { ok: false, message: "Add the Gemini API key first." };
    const r = await get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { "x-goog-api-key": config.geminiApiKey });
    if (typeof r === "string") return { ok: false, message: r };
    return r.status === 200 ? { ok: true, message: "Connected." } : { ok: false, message: `Gemini: ${reason(r.body, r.status)}` };
  }

  const { endpoint, key, apiVersion } = config.azure.docIntel;
  if (!endpoint || !key) return { ok: false, message: "Add the Azure endpoint and key first." };
  const r = await get(`${endpoint}/documentintelligence/info?api-version=${encodeURIComponent(apiVersion)}`, { "Ocp-Apim-Subscription-Key": key });
  if (typeof r === "string") return { ok: false, message: r };
  return r.status === 200 ? { ok: true, message: "Connected to Azure Document Intelligence." } : { ok: false, message: `Azure: ${reason(r.body, r.status)}` };
}
