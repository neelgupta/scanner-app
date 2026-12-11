/**
 * Ask Nitya: a chat about one saved card. The phone sends the card's details, the chat so far and the new question;
 * the AI looks the person and their company up on the web (Gemini with Google Search, or OpenAI with web search) and
 * answers with its sources. Questions that aren't about this card get a fixed "only about this card" reply.
 * Nothing is stored: the conversation lives on the phone.
 */
import { ApiError, type Content } from "@google/genai";
import { z } from "zod";
import { recordAi } from "./aiUsage";
import { config } from "./config";
import { requireReader } from "./extract";
import { ExtractionError } from "./extractCommon";
import { getClient, geminiJson, isTransient, toExtractionError, toGeminiSchema } from "./geminiExtract";
import { openaiJson } from "./openaiExtract";

const text = (max: number) => z.string().trim().max(max).nullish();

export const AskIn = z.object({
  /** The card's details as the app has them (sheet column names → values). */
  card: z.object({
    name: text(150),
    designation: text(150),
    business: text(200),
    category: text(100),
    website: text(300),
    emails: z.array(z.string().trim().max(200)).max(3).default([]),
    phones: z.array(z.string().trim().max(50)).max(3).default([]),
    social: text(500),
    address: text(500),
    city: text(100),
    state: text(100),
    country: text(100),
    notes: text(1000),
    event: text(150),
    conversationNote: text(1000),
  }),
  /** The chat so far, oldest first (only the last turns are used). */
  history: z
    .array(z.object({ role: z.enum(["user", "nitya"]), text: z.string().max(6000) }))
    .max(40)
    .default([]),
  question: z.string().trim().min(1).max(500),
  /** Which chat to keep it in: the card's id, or for a card not on the server a key the phone makes. */
  cardKey: z.string().trim().min(1).max(300).optional(),
});
export type AskIn = z.infer<typeof AskIn>;

export type Source = { title: string; url: string };
/** `searched`: what was searched on the web for this answer (empty: answered without searching). */
export type AskOut = { answer: string; sources: Source[]; searched: string[]; offTopic: boolean };

const OFF_TOPIC = "OFF_TOPIC";
export const OFF_TOPIC_REPLY =
  "I can only help with questions about this card: the person, their company, what they do and how to follow up with them. Ask me something about them.";

/** Only the last turns go to the AI: enough for follow-up questions, without growing the cost. */
const HISTORY_TURNS = 12;

function systemPrompt(card: AskIn["card"]): string {
  const details = Object.fromEntries(Object.entries(card).filter(([, v]) => (Array.isArray(v) ? v.length : v)));
  return `You are Nitya, the assistant in NoKard, a business-card app. The user scanned the business card below and
is asking about it. Today is ${new Date().toISOString().slice(0, 10)}.

The card (as read from the photo, plus the user's own notes):
${JSON.stringify(details, null, 2)}

What you answer:
- Questions about this person and their company: who they are, their role, the company's business, products and
  services, size, locations, history, recent news, website and public social profiles, customers, competitors and
  market, and how the user could approach, pitch to or follow up with them. Also questions about the card itself
  (what it says, the user's notes, the event where they met).
- Always search the web before answering, even if you think you know or the card seems to answer it, and give
  everything useful you find. Search several ways when the first finds nothing: the business name with the city or
  country, the phone numbers on the card, the website or email domain, and business listings (Google Maps,
  Justdial, IndiaMART, LinkedIn, company registers). Match on the company, phone, website, email domain and city
  so you find the right people: a name alone can belong to many. If you can't be sure a result is about them,
  say so.
- The business's own public details are fine to find and share: its office or shop address, map location,
  business phone and email, opening hours, website and social pages.
- Never look for or share private or sensitive details about the person: home address, family, health, religion,
  personal finances, or personal phone numbers and emails not on the card.
- Never invent facts. Use only results that are clearly about this business or person; ignore and never mention
  or cite results about other people or companies with similar names.

What you don't answer: anything not about this person, their company or this card (general knowledge, other
people or companies unrelated to them, coding, writing unrelated texts, jokes, maths, the app itself, and so on).
For those, reply with exactly ${OFF_TOPIC} and nothing else. A follow-up to an earlier answer about them is fine.

How you answer, like a sharp human assistant briefing a busy salesperson, not a chatbot:
- Give the answer itself, first. Usually 1-3 sentences; a short "- " list only when listing several facts
  (products, branches, people). Facts only: no introductions, no restating the question.
- Found it: state it plainly, e.g. "Shop 4, Vazirabad Road, Nanded 431601 (listed on Justdial)."
- Not found: say so in one sentence, e.g. "There's no public address online for Mukesh Computer & Security System
  in Nanded." Add at most one short practical pointer only if useful (e.g. the card's number is the quickest way
  to ask).
- Never describe what or how you searched (the app shows that), never offer options or next steps, never write
  sample messages unless asked, never end with a question, no apologies, no filler.
- In the language of the question. Plain text only: no markdown headings, bold or tables. No URLs in the text:
  sources are shown separately.`;
}

/** Plain text for the phone: markdown links, bold and headings removed. */
function clean(s: string): string {
  return s
    .replace(/\s*\(\[[^\]]*\]\([^)]*\)\)/g, "") // OpenAI's inline citations: ([site](url))
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*\*\s+/gm, "- ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const NOT_FOUND = /\b(no public|couldn['’]t find|could not find|not find any|nothing (public|online)|no (online )?(listing|information|record)s? (online|found))\b/i;

function finish(raw: string, sources: Source[], searched: string[]): AskOut {
  const answer = clean(raw);
  if (!answer) throw new ExtractionError("Nitya couldn't answer that. Try asking another way.", 502);
  if (answer.replace(/[^A-Z_]/g, "").startsWith(OFF_TOPIC)) return { answer: OFF_TOPIC_REPLY, sources: [], searched: [], offTopic: true };
  // "Nothing found" answers come with whatever the search turned up about others: those aren't sources.
  if (NOT_FOUND.test(answer) && answer.length < 400) sources = [];
  const seen = new Set<string>();
  const unique = sources.filter((s) => s.url && !seen.has(s.url) && seen.add(s.url)).slice(0, 6);
  const queries = [...new Set(searched.map((q) => q.trim()).filter(Boolean))].slice(0, 5);
  return { answer, sources: unique, searched: queries, offTopic: false };
}

export async function askAboutCard(input: AskIn): Promise<AskOut> {
  const turns = input.history.slice(-HISTORY_TURNS).filter((t) => t.text.trim());
  const gemini = requireReader() === "gemini"; // Azure only reads text off photos; like drafts, the rest is OpenAI there
  if (!(await isAboutCard(input, turns, gemini))) return { answer: OFF_TOPIC_REPLY, sources: [], searched: [], offTopic: true };
  const system = systemPrompt(input.card);
  const question = withSubject(input.card, input.question);
  return gemini ? askGemini(system, turns, question) : askOpenAI(system, turns, question);
}

// ---------- Is it about this card? ----------

const Relevance = z.object({ about: z.boolean().describe("true when the question is about this card's person or company") });
const { $schema: _drop, ...RELEVANCE_SCHEMA } = z.toJSONSchema(Relevance) as Record<string, unknown>;
const GEMINI_RELEVANCE_SCHEMA = toGeminiSchema(z.toJSONSchema(Relevance));

const RELEVANCE_SYSTEM = `A user of a business-card app is chatting about one scanned card. Decide whether their new
question is about that card: the person, their company or business, its products, services, address, contact
details, news, market, competitors, or how to contact, approach, pitch to or follow up with them, or what the card
or the user's notes say. A short follow-up to the earlier chat ("and their website?", "more", "why?") counts.
Anything else is not about the card: general knowledge, other unrelated people or companies, coding, maths, poems,
jokes, recipes, the app itself, and so on. Answer as JSON: {"about": true} or {"about": false}.`;

/**
 * A quick, cheap check before searching the web. Asked separately: with the card in front of every question and a
 * search forced, the answering model treats any question as being about the card. If the check itself fails, the
 * question goes through (the answering model is also told to refuse off-topic questions).
 */
async function isAboutCard(input: AskIn, turns: AskIn["history"], gemini: boolean): Promise<boolean> {
  const c = input.card;
  const user = JSON.stringify({
    card: { name: c.name, designation: c.designation, business: c.business, category: c.category, website: c.website, city: c.city, country: c.country },
    earlierChat: turns.slice(-4).map((t) => `${t.role}: ${t.text.slice(0, 300)}`),
    question: input.question,
  });
  try {
    const text = gemini
      ? await geminiJson([{ text: user }], GEMINI_RELEVANCE_SCHEMA, RELEVANCE_SYSTEM)
      : await openaiJson(RELEVANCE_SYSTEM, user, "relevance", RELEVANCE_SCHEMA);
    return Relevance.parse(JSON.parse(text ?? "")).about;
  } catch (e) {
    console.warn(`Ask Nitya: relevance check failed (${(e as Error).message}); answering anyway`);
    return true;
  }
}

/**
 * The question with who it's about in front ("About Mukesh Computer & Security System (Pune; phone 72767…): Can I
 * get address"). Without it the AI tends to search the web for the bare question, which finds nothing.
 */
function withSubject(c: AskIn["card"], question: string): string {
  const who = [c.business, c.name && c.business ? `(${c.name}${c.designation ? `, ${c.designation}` : ""})` : c.name]
    .filter(Boolean)
    .join(" ");
  const where = [c.city, c.state, c.country].filter(Boolean).join(", ");
  const contact = [c.website, c.emails[0]?.split("@")[1], c.phones[0] && `phone ${c.phones[0]}`].filter(Boolean).join("; ");
  const extra = [where, contact].filter(Boolean).join("; ");
  if (!who) return question;
  return `About ${who}${extra ? ` [${extra}]` : ""}. When you search the web, include the business name (and city if known). Question: ${question}`;
}

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

// ---------- Gemini, with Google Search ----------

const GEMINI_TIMEOUT_MS = 45_000;
const GEMINI_BUDGET_MS = 80_000;

async function askGemini(system: string, turns: AskIn["history"], question: string): Promise<AskOut> {
  const ai = getClient();
  const contents: Content[] = [
    ...turns.map((t) => ({ role: t.role === "user" ? "user" : "model", parts: [{ text: t.text }] })),
    { role: "user", parts: [{ text: question }] },
  ];
  const started = Date.now();
  let lastError: unknown;
  let lastModel = config.geminiModels[0];
  for (const model of config.geminiModels) {
    const remaining = GEMINI_BUDGET_MS - (Date.now() - started);
    if (remaining < 8_000) break;
    lastModel = model;
    const attemptStarted = Date.now();
    try {
      const r = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction: system,
          tools: [{ googleSearch: {} }],
          httpOptions: { timeout: Math.min(GEMINI_TIMEOUT_MS, remaining), retryOptions: { attempts: 1 } },
        },
      });
      const usage = r.usageMetadata;
      recordAi({
        provider: "gemini",
        model: r.modelVersion ?? model,
        inputTokens: usage?.promptTokenCount ?? 0,
        outputTokens: (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0),
        durationMs: Date.now() - attemptStarted,
        ok: true,
      });
      const cand = r.candidates?.[0];
      if (r.promptFeedback?.blockReason || cand?.finishReason === "SAFETY" || cand?.finishReason === "PROHIBITED_CONTENT")
        throw new ExtractionError("Nitya can't answer that one.", 422);
      const sources = (cand?.groundingMetadata?.groundingChunks ?? [])
        .map((c) => ({ title: c.web?.title ?? c.web?.domain ?? "", url: c.web?.uri ?? "" }))
        .filter((s) => s.url);
      return finish(r.text ?? "", sources, cand?.groundingMetadata?.webSearchQueries ?? []);
    } catch (e) {
      if (e instanceof ExtractionError) throw e;
      lastError = e;
      recordAi({ provider: "gemini", model, durationMs: Date.now() - attemptStarted, ok: false, error: (e as Error).message });
      const status = e instanceof ApiError ? e.status : "timeout/network";
      console.warn(`Ask Nitya: Gemini model ${model} failed (${status})${isTransient(e) ? ", trying next model" : ""}`);
      if (!isTransient(e)) throw toExtractionError(e, model);
    }
  }
  throw toExtractionError(lastError, lastModel);
}

// ---------- OpenAI, with web search (Responses API) ----------

const OPENAI_TIMEOUT_MS = 80_000;

type ResponsesBody = {
  model?: string;
  usage?: { input_tokens?: number; output_tokens?: number };
  output?: {
    type: string;
    /** web_search_call: what was searched. */
    action?: { type?: string; query?: string; queries?: string[] };
    content?: { type: string; text?: string; refusal?: string; annotations?: { type: string; url?: string; title?: string }[] }[];
  }[];
};

async function askOpenAI(system: string, turns: AskIn["history"], question: string): Promise<AskOut> {
  const input = [
    ...turns.map((t) => ({ role: t.role === "user" ? "user" : "assistant", content: t.text })),
    { role: "user", content: question },
  ];
  const started = Date.now();
  let model = config.openai.askModel;
  const call = (withSearch: boolean) =>
    fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.openai.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        instructions: system,
        input,
        // "required": it always searches (left to itself it often answers from the card alone).
        ...(withSearch ? { tools: [{ type: "web_search", search_context_size: "high" }], tool_choice: "required" } : {}),
        // Short answers (GPT-5 models only; older ones reject the setting).
        ...(/^gpt-5/.test(model) ? { text: { verbosity: "low" } } : {}),
      }),
      signal: AbortSignal.timeout(OPENAI_TIMEOUT_MS - (Date.now() - started)),
    });
  let res: Response;
  try {
    res = await call(true);
    // The Ask model isn't available on this account: use the card-reading model instead.
    if ((res.status === 404 || res.status === 400) && model !== config.openai.model && /model/i.test(await res.clone().text())) {
      console.warn(`Ask Nitya: OpenAI model ${model} isn't available; using ${config.openai.model}`);
      model = config.openai.model;
      res = await call(true);
    }
    // A model without web search still answers from the card and what it knows.
    if (res.status === 400) {
      const body = await res.clone().text();
      if (/web_search|tool/i.test(body)) {
        console.warn(`Ask Nitya: OpenAI model ${model} can't search the web; answering without it`);
        res = await call(false);
      }
    }
  } catch (e) {
    recordAi({ provider: "openai", model, durationMs: Date.now() - started, ok: false, error: (e as Error).message });
    throw new ExtractionError("Nitya didn't answer in time. Check the server's internet connection and try again.", 504);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    recordAi({ provider: "openai", model, durationMs: Date.now() - started, ok: false, error: `${res.status} ${body.slice(0, 300)}` });
    console.warn(`Ask Nitya: OpenAI error ${res.status}: ${body.slice(0, 500)}`);
    if (res.status === 401) throw new ExtractionError("The server's OpenAI key is invalid (check OPENAI_API_KEY).", 500);
    if (res.status === 429)
      throw new ExtractionError(/quota|billing/i.test(body) ? "The server's OpenAI account is out of credit." : "Nitya is busy. Try again in a minute.", 503);
    if (res.status >= 500) throw new ExtractionError("The AI service is very busy right now. Try again in a minute.", 503);
    throw new ExtractionError(`The AI service returned an error (${res.status}).`, 502);
  }
  const body = (await res.json()) as ResponsesBody;
  recordAi({
    provider: "openai",
    model: body.model ?? model,
    inputTokens: body.usage?.input_tokens ?? 0,
    outputTokens: body.usage?.output_tokens ?? 0,
    durationMs: Date.now() - started,
    ok: true,
  });
  const parts = (body.output ?? []).filter((o) => o.type === "message").flatMap((o) => o.content ?? []);
  if (parts.some((p) => p.type === "refusal")) throw new ExtractionError("Nitya can't answer that one.", 422);
  const answer = parts
    .filter((p) => p.type === "output_text")
    .map((p) => p.text ?? "")
    .join("\n");
  const sources = parts
    .flatMap((p) => p.annotations ?? [])
    .filter((a) => a.type === "url_citation" && a.url)
    .map((a) => ({ title: a.title || host(a.url!), url: a.url!.replace(/[?&]utm_source=openai$/, "") }));
  const searched = (body.output ?? [])
    .filter((o) => o.type === "web_search_call")
    .flatMap((o) => [o.action?.query, ...(o.action?.queries ?? [])])
    .filter((q): q is string => !!q);
  return finish(answer, sources, searched);
}
