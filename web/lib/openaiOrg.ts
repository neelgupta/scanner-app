/**
 * OpenAI's own numbers for the organization (Usage and Costs APIs, which need an Admin key): requests, tokens and
 * spend per day range, by model and by API key. The AI usage page puts them next to what this app logged, so the
 * difference (other apps using the same key, calls this server doesn't make) is visible instead of guessed.
 */
import { config } from "./config";
import { ExtractionError } from "./extractCommon";

export type OrgUsage = {
  requests: number;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  /** USD, from the Costs API (null if it couldn't be read). */
  costUsd: number | null;
  byModel: { model: string; requests: number; inputTokens: number; outputTokens: number }[];
  byKey: { keyId: string; requests: number; inputTokens: number; outputTokens: number }[];
};

type Page = { data?: { results?: Record<string, any>[] }[]; has_more?: boolean; next_page?: string | null; error?: { message?: string } };

async function get(path: string, params: [string, string][]): Promise<Page> {
  const pages: Page[] = [];
  let next: string | null | undefined;
  for (let i = 0; i < 10; i++) {
    const q = new URLSearchParams(params);
    if (next) q.set("page", next);
    const res = await fetch(`https://api.openai.com/v1/organization/${path}?${q}`, {
      headers: { Authorization: `Bearer ${config.openai.adminKey}` },
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json().catch(() => ({}))) as Page;
    if (!res.ok) {
      const why = body.error?.message ?? `error ${res.status}`;
      throw new ExtractionError(res.status === 401 || res.status === 403 ? `OpenAI refused the Admin key: ${why}` : `OpenAI: ${why}`, 502);
    }
    pages.push(body);
    if (!body.has_more || !body.next_page) break;
    next = body.next_page;
  }
  return { data: pages.flatMap((p) => p.data ?? []) };
}

/** `from` and `to` are YYYY-MM-DD, taken as UTC days (as OpenAI's dashboard does); `to` is included. */
export async function orgUsage(from: string, to: string): Promise<OrgUsage> {
  if (!config.openai.adminKey) throw new ExtractionError("Add an OpenAI Admin key in Settings → API keys to compare with OpenAI.", 400);
  const start = Math.floor(Date.parse(`${from}T00:00:00Z`) / 1000);
  const end = Math.floor(Date.parse(`${to}T00:00:00Z`) / 1000) + 86400;
  const range: [string, string][] = [
    ["start_time", String(start)],
    ["end_time", String(end)],
    ["bucket_width", "1d"],
    ["limit", "31"],
  ];
  const [usage, costs] = await Promise.all([
    get("usage/completions", [...range, ["group_by", "model"], ["group_by", "api_key_id"]]),
    get("costs", range).catch((e) => {
      console.warn(`OpenAI costs not read: ${(e as Error).message}`);
      return null;
    }),
  ]);
  const out: OrgUsage = { requests: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, costUsd: null, byModel: [], byKey: [] };
  const models = new Map<string, OrgUsage["byModel"][number]>();
  const keys = new Map<string, OrgUsage["byKey"][number]>();
  for (const bucket of usage.data ?? [])
    for (const r of bucket.results ?? []) {
      const rq = Number(r.num_model_requests ?? 0);
      const inp = Number(r.input_tokens ?? 0);
      const outp = Number(r.output_tokens ?? 0);
      out.requests += rq;
      out.inputTokens += inp;
      out.cachedTokens += Number(r.input_cached_tokens ?? 0);
      out.outputTokens += outp;
      const m = models.get(r.model ?? "?") ?? { model: r.model ?? "?", requests: 0, inputTokens: 0, outputTokens: 0 };
      m.requests += rq;
      m.inputTokens += inp;
      m.outputTokens += outp;
      models.set(m.model, m);
      const k = keys.get(r.api_key_id ?? "?") ?? { keyId: r.api_key_id ?? "(no key)", requests: 0, inputTokens: 0, outputTokens: 0 };
      k.requests += rq;
      k.inputTokens += inp;
      k.outputTokens += outp;
      keys.set(k.keyId, k);
    }
  if (costs) out.costUsd = (costs.data ?? []).flatMap((b) => b.results ?? []).reduce((n, r) => n + Number(r.amount?.value ?? 0), 0);
  out.byModel = [...models.values()].sort((a, b) => b.inputTokens - a.inputTokens);
  out.byKey = [...keys.values()].sort((a, b) => b.inputTokens - a.inputTokens);
  return out;
}
