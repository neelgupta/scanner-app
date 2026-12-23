import { z } from "zod";
import { config } from "@/lib/config";
import { HttpError, deps, json, readJson, requirePerm, route, syncApiKeys } from "@/lib/http";

export const dynamic = "force-dynamic";

const TestIn = z.object({ service: z.enum(["razorpay", "openai", "gemini", "azure", "google", "whatsapp", "turnstile"]) });

/** Tries the saved key for one service with a harmless read (lists models / payments): ok, or the service's reason. */
export const POST = route(async (req) => {
  await requirePerm(req, "settings", "edit");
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

async function test(service: "razorpay" | "openai" | "gemini" | "azure" | "google" | "whatsapp" | "turnstile"): Promise<Result> {
  if (service === "razorpay") return deps.payments.check();

  if (service === "turnstile") {
    const { siteKey, secretKey } = config.turnstile;
    if (!siteKey || !secretKey) return { ok: false, message: "Add the site key and the secret key first." };
    // A made-up answer: Cloudflare then says whether it knows the secret.
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret: secretKey, response: "test" }),
      signal: AbortSignal.timeout(10_000),
    }).then((r) => r.json() as Promise<{ "error-codes"?: string[] }>, () => null);
    if (!res) return { ok: false, message: "Couldn't reach Cloudflare." };
    return res["error-codes"]?.includes("invalid-input-secret")
      ? { ok: false, message: "Cloudflare doesn't accept this secret key." }
      : { ok: true, message: "The secret key works. Open /admin in a private window and check the box shows before you log out here." };
  }

  if (service === "whatsapp") {
    const { token, phoneId } = config.whatsapp;
    if (!token || !phoneId) return { ok: false, message: "Add the access token and the phone number ID first." };
    const r = await get(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}?fields=display_phone_number`, { Authorization: `Bearer ${token}` });
    if (typeof r === "string") return { ok: false, message: r };
    return r.status === 200
      ? { ok: true, message: `Connected. Alerts are sent from ${r.body.display_phone_number ?? "this number"}.` }
      : { ok: false, message: `WhatsApp: ${reason(r.body, r.status)}` };
  }

  if (service === "google") {
    const { webClientId, clientSecret } = config.google;
    if (!webClientId || !clientSecret) return { ok: false, message: "Add the web client ID and the client secret first." };
    // A made-up code: Google says "invalid_grant" when the client ID and secret are right, "invalid_client" when not.
    try {
      const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code: "nokard-test", client_id: webClientId, client_secret: clientSecret, grant_type: "authorization_code", redirect_uri: "" }),
        signal: AbortSignal.timeout(15_000),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; error_description?: string };
      if (body.error === "invalid_grant") return { ok: true, message: "The client ID and secret are right. Users can connect Gmail in the app." };
      if (body.error === "invalid_client" || body.error === "unauthorized_client")
        return { ok: false, message: "Google doesn't accept this client ID and secret together. Copy both from the same Web client." };
      return { ok: false, message: `Google: ${body.error_description ?? body.error ?? res.status}` };
    } catch (e) {
      return { ok: false, message: `Couldn't reach Google: ${(e as Error).message}` };
    }
  }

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
