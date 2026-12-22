/**
 * AI usage log: every call to an AI service (Azure OCR, OpenAI, Gemini) with who made it, what for, the model,
 * how much it used (OCR pages, tokens, photos), how long it took, whether it worked and an estimated cost.
 * Shown on the admin panel's AI usage page.
 *
 * The AI code only reports what it did (recordAi); who and why come from the request, set by the scan and draft
 * routes with withAiContext. Logging never fails or slows the request: errors are only written to the server log.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { Db } from "./db";

export type Purpose = "scan" | "draft" | "search" | "ask" | "check";
export type Provider = "azure-ocr" | "openai" | "gemini";

type Context = { username: string; userId: string; purpose: Purpose };
const context = new AsyncLocalStorage<Context>();

/** Runs fn with "this AI work is for <user>, for <purpose>". */
export function withAiContext<T>(user: { id: string; username: string }, purpose: Purpose, fn: () => Promise<T>): Promise<T> {
  return context.run({ username: user.username, userId: user.id, purpose }, fn);
}

export type AiCall = {
  provider: Provider;
  model: string;
  pages?: number;
  images?: number;
  inputTokens?: number;
  /** Of the input tokens, how many OpenAI served from its cache (billed at a discount). */
  cachedTokens?: number;
  outputTokens?: number;
  /** Set for calls made outside a request (the start-up model check); otherwise the request's purpose. */
  purpose?: Purpose;
  /** Web searches the model ran (Ask Nitya), billed per search on top of tokens. */
  searches?: number;
  durationMs: number;
  ok: boolean;
  error?: string;
};

/**
 * List prices in USD (Dec 2026): per page for OCR, per million tokens for models, per web search. Estimates only;
 * the real bill is in each provider's console. A model that isn't listed is logged with no cost.
 *
 * Web search: OpenAI charges $10 per 1,000 searches. Gemini 2.5 grounding is free up to 1,500 prompts a day (then
 * $35 per 1,000), so it's priced at 0 here; Gemini 3 and later charge $14 per 1,000 searches.
 */
const PRICES: Record<string, { page?: number; input?: number; output?: number; search?: number }> = {
  "prebuilt-read": { page: 1.5 / 1000 },
  "gpt-4.1-mini": { input: 0.4, output: 1.6 },
  "gpt-4.1-nano": { input: 0.1, output: 0.4 },
  "gpt-4.1": { input: 2, output: 8 },
  "gpt-4o": { input: 2.5, output: 10 },
  "gpt-4o-mini": { input: 0.15, output: 0.6 },
  "gpt-5-mini": { input: 0.25, output: 2 },
  "gpt-5.4-mini": { input: 0.75, output: 4.5 },
  "gemini-2.5-flash": { input: 0.3, output: 2.5 },
  "gemini-2.5-flash-lite": { input: 0.1, output: 0.4 },
};

const OPENAI_SEARCH = 10 / 1000;
const GEMINI3_SEARCH = 14 / 1000;

/** Per-search fee for a model (see above). */
function searchPrice(model: string): number {
  if (model.startsWith("gpt-")) return OPENAI_SEARCH;
  if (/^gemini-([3-9]|\d\d)/.test(model)) return GEMINI3_SEARCH;
  return 0;
}

/** What OpenAI charges for cached input, as a share of the normal input price (GPT-5 and later 10%, 4.1 25%, 4o 50%). */
function cachedShare(model: string): number {
  if (/^gpt-([5-9]|\d\d)/.test(model)) return 0.1;
  if (model.startsWith("gpt-4.1")) return 0.25;
  if (model.startsWith("gpt-4o")) return 0.5;
  return 1;
}

export function estimateCost(c: Pick<AiCall, "model" | "pages" | "inputTokens" | "cachedTokens" | "outputTokens" | "searches">): number | null {
  // "gpt-4.1-mini-2025-04-14" is priced as "gpt-4.1-mini"; the longest matching name wins.
  const key = Object.keys(PRICES)
    .sort((a, b) => b.length - a.length)
    .find((k) => c.model === k || c.model.startsWith(`${k}-`));
  if (!key) return null;
  const p = PRICES[key];
  return (
    (c.pages ?? 0) * (p.page ?? 0) +
    (((c.inputTokens ?? 0) - Math.min(c.cachedTokens ?? 0, c.inputTokens ?? 0)) * (p.input ?? 0) +
      Math.min(c.cachedTokens ?? 0, c.inputTokens ?? 0) * (p.input ?? 0) * cachedShare(c.model) +
      (c.outputTokens ?? 0) * (p.output ?? 0)) /
      1e6 +
    (c.searches ?? 0) * (p.search ?? searchPrice(c.model))
  );
}

type Row = AiCall & Partial<Context>;
let sink: ((row: Row) => Promise<void>) | null = null;

/** Where calls are written (set once by http.ts, so the AI code doesn't depend on the database). */
export function setAiUsageSink(fn: (row: Row) => Promise<void>) {
  sink = fn;
}

/** Called by the AI code after each call. */
export function recordAi(call: AiCall) {
  const ctx = context.getStore();
  sink?.({ ...ctx, ...call }).catch((e) => console.warn(`Couldn't log AI usage: ${(e as Error).message}`));
}

/** The server's local calendar day of a call ($3: minutes from UTC). */
const LOCAL_DAY = "((at at time zone 'UTC') + make_interval(mins => $3::int))::date";

/** userId: one user's calls (by permanent id, so a reused username doesn't mix two people). */
export type UsageFilter = { from: string; to: string; userId?: string; provider?: string; purpose?: string };

export class AiUsageStore {
  constructor(private readonly db: Db) {}

  async record(c: Row) {
    await this.db.query(
      `insert into ai_usage (username, purpose, provider, model, pages, images, input_tokens, output_tokens, duration_ms, ok, error, cost_usd, user_id, searches, cached_tokens)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        c.username ?? null,
        c.purpose ?? "scan",
        c.provider,
        c.model,
        c.pages ?? 0,
        c.images ?? 0,
        c.inputTokens ?? 0,
        c.outputTokens ?? 0,
        Math.round(c.durationMs),
        c.ok,
        c.error?.slice(0, 500) ?? null,
        estimateCost(c),
        c.userId ?? null,
        c.searches ?? 0,
        c.cachedTokens ?? 0,
      ],
    );
  }

  /** The where clause and its parameters for a filter ($1..$3 are from, to and the server's offset from UTC). */
  private where(f: UsageFilter) {
    // Days are the server's local calendar days (as on the Dashboard). Passed as minutes from UTC, not a zone name:
    // Node may call India "Asia/Calcutta", which PostgreSQL doesn't know (it uses "Asia/Kolkata").
    const offsetMinutes = -new Date().getTimezoneOffset();
    const params: unknown[] = [f.from, f.to, offsetMinutes];
    const where = [`${LOCAL_DAY} between $1::date and $2::date`];
    const filters: [string, string | undefined][] = [
      ["user_id", f.userId],
      ["provider", f.provider],
      ["purpose", f.purpose],
    ];
    for (const [col, v] of filters) {
      if (!v) continue;
      params.push(v);
      where.push(`${col} = $${params.length}`);
    }
    return { w: `where ${where.join(" and ")}`, params };
  }

  /** Everything the AI usage page shows for local dates from..to (inclusive), optionally for one user/service/purpose. */
  async report(f: UsageFilter) {
    const { w, params } = this.where(f);
    const sums = `count(*)::int as calls, count(*) filter (where not ok)::int as errors,
      coalesce(sum(cost_usd), 0)::float as cost, coalesce(sum(pages), 0)::int as pages, coalesce(sum(images), 0)::int as images,
      coalesce(sum(input_tokens), 0)::int as input_tokens, coalesce(sum(output_tokens), 0)::int as output_tokens, coalesce(sum(searches), 0)::int as searches,
      coalesce(round(avg(duration_ms)), 0)::int as avg_ms`;
    const [totals] = await this.db.query(`select ${sums}, count(distinct username)::int as users from ai_usage ${w}`, params);
    const [byModel, byPurpose, byUser, byDay, recent] = await Promise.all([
      this.db.query(`select provider, model, ${sums} from ai_usage ${w} group by provider, model order by cost desc, calls desc`, params),
      this.db.query(`select purpose, ${sums} from ai_usage ${w} group by purpose order by calls desc`, params),
      this.db.query(
        `select a.user_id, a.username, (u.id is null or u.removed_at is not null) as removed, ${sums},
           count(*) filter (where a.purpose = 'scan' and a.provider <> 'azure-ocr')::int as scans,
           count(*) filter (where a.purpose = 'draft')::int as drafts,
           max(a.at) as last_at
         from (select * from ai_usage ${w}) a left join users u on u.id = a.user_id
         group by a.user_id, a.username, u.id, u.removed_at order by cost desc, calls desc`,
        params,
      ),
      this.db.query(
        `select to_char(${LOCAL_DAY}, 'YYYY-MM-DD') as day, ${sums}
         from ai_usage ${w} group by 1 order by 1`,
        params,
      ),
      this.db.query(`select * from ai_usage ${w} order by at desc limit 300`, params),
    ]);
    return { totals, byModel, byPurpose, byUser, byDay, recent };
  }

  /** One page of calls for a filter, newest first, and how many there are in all. */
  async calls(f: UsageFilter, offset: number, limit: number) {
    const { w, params } = this.where(f);
    const [rows, [{ total }]] = await Promise.all([
      this.db.query(`select * from ai_usage ${w} order by at desc, id desc offset ${offset} limit ${limit}`, params),
      this.db.query(`select count(*)::int as total from ai_usage ${w}`, params),
    ]);
    return { calls: rows, total: total as number };
  }

  /** Estimated cost and number of calls for local dates from..to (inclusive), for the Dashboard. */
  async total(from: string, to: string, userId?: string): Promise<{ cost: number; calls: number }> {
    const { w, params } = this.where({ from, to, userId });
    const [r] = await this.db.query(`select coalesce(sum(cost_usd), 0)::float as cost, count(*)::int as calls from ai_usage ${w}`, params);
    return { cost: r.cost as number, calls: r.calls as number };
  }

  /** Users and services that appear in the log (for the page's filters); with userId, only that user's. */
  async options(userId?: string) {
    const mine = userId ? " and a.user_id = $1" : "";
    const [users, providers] = await Promise.all([
      this.db.query(
        `select distinct a.user_id, a.username, (u.id is null or u.removed_at is not null) as removed
         from ai_usage a left join users u on u.id = a.user_id where a.user_id is not null${mine} order by a.username`,
        userId ? [userId] : [],
      ),
      this.db.query(`select distinct provider from ai_usage a ${userId ? "where a.user_id = $1" : ""} order by 1`, userId ? [userId] : []),
    ]);
    return {
      users: users.map((r) => ({ id: r.user_id as string, username: r.username as string, removed: !!r.removed })),
      providers: providers.map((r) => r.provider as string),
    };
  }
}
