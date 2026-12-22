"use client";

/**
 * AI usage: every call the server made to an AI service (Azure OCR, OpenAI, Gemini) in a date range:
 * cost, who used it, for what, which model, how much (pages, photos, tokens), how long it took and failures.
 */
import { OpenAiCompare } from "./OpenAiCompare";
import { SearchSelect } from "./SearchSelect";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Expired, api, timeAgo, useAdmin, can, seesAll } from "./client";
import { csvTime, downloadCsv } from "./csv";
import { Pages } from "./Pages";
import { DEFAULT_RANGE, DateFilter, longDay, rangeFromParams } from "./DateRange";

type Sums = {
  calls: number;
  errors: number;
  cost: number;
  pages: number;
  images: number;
  input_tokens: number;
  output_tokens: number;
  searches: number;
  avg_ms: number;
};
type Call = {
  id: string;
  at: string;
  username: string | null;
  purpose: string;
  provider: string;
  model: string;
  pages: number;
  images: number;
  input_tokens: number;
  output_tokens: number;
  searches: number;
  duration_ms: number;
  ok: boolean;
  error: string | null;
  cost_usd: number | null;
};
type Usage = {
  range: { from: string; to: string; earliest: string };
  filter: { user: string | null; provider: string | null; purpose: string | null };
  usdToInr: number;
  setup: { reader: string; ocr: string | null; model: string | null };
  options: { users: { id: string; username: string; removed: boolean }[]; providers: string[] };
  totals: Sums & { users: number };
  byModel: (Sums & { provider: string; model: string })[];
  byPurpose: (Sums & { purpose: string })[];
  byUser: (Sums & { user_id: string | null; username: string | null; removed: boolean; scans: number; drafts: number; last_at: string })[];
  byDay: (Sums & { day: string })[];
};
type CallsPage = { calls: Call[]; total: number };

/** Calls per page in the Calls list. */
const PAGE = 50;
/** Users per page in the By user list (all come with the report; the tiles add them all up). */
const USER_PAGE = 25;

const PROVIDER: Record<string, string> = { "azure-ocr": "Azure OCR", openai: "OpenAI", gemini: "Google Gemini" };
const PURPOSE: Record<string, string> = { scan: "Card scan", draft: "Follow-up draft", search: "AI search", ask: "Ask Nitya", check: "Start-up model check" };
const n = (v: number) => v.toLocaleString("en-IN");
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export default function AiUsageView() {
  const { me, onExpired } = useAdmin();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const range = rangeFromParams(new URLSearchParams(params.toString()));
  const user = params.get("user") ?? "";
  const provider = params.get("provider") ?? "";
  const purpose = params.get("purpose") ?? "";
  const [data, setData] = useState<Usage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [calls, setCalls] = useState<CallsPage | null>(null);
  const [offset, setOffset] = useState(0);
  const [userPage, setUserPage] = useState(1);
  const [exporting, setExporting] = useState(false);

  /** The range and filters as a query string (the same for the report and its calls). */
  const filterQuery = useCallback(() => {
    const q = new URLSearchParams({ from: range.from, to: range.to });
    if (user) q.set("user", user);
    if (provider) q.set("provider", provider);
    if (purpose) q.set("purpose", purpose);
    return q;
  }, [range.from, range.to, user, provider, purpose]);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api<Usage>("GET", `/admin/api/ai-usage?${filterQuery()}`));
    } catch (e) {
      if (e instanceof Expired) onExpired(e.message);
      else setError((e as Error).message);
    }
  }, [onExpired, filterQuery]);

  useEffect(() => {
    load();
  }, [load]);

  // A new range or filter starts the Calls list again from the newest.
  useEffect(() => {
    setOffset(0);
    setUserPage(1);
  }, [filterQuery]);

  useEffect(() => {
    let stale = false;
    (async () => {
      try {
        const q = filterQuery();
        q.set("offset", String(offset));
        q.set("limit", String(PAGE));
        const page = await api<CallsPage>("GET", `/admin/api/ai-usage/calls?${q}`);
        if (!stale) setCalls(page);
      } catch (e) {
        if (stale) return;
        if (e instanceof Expired) onExpired(e.message);
        else setError((e as Error).message);
      }
    })();
    return () => {
      stale = true;
    };
  }, [onExpired, filterQuery, offset]);

  /** Changes the address (range and filters live there, so a view can be bookmarked). */
  const setParams = (changes: Record<string, string | null>) => {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (!v) q.delete(k);
      else q.set(k, v);
    }
    if (q.get("range") === DEFAULT_RANGE) q.delete("range");
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const setRange = (next: { key: string; from?: string; to?: string }) =>
    next.key === "custom"
      ? setParams({ range: "custom", from: next.from!, to: next.to! })
      : setParams({ range: next.key, from: null, to: null });

  if (!data) return <section>{error ? <p className="error">{error}</p> : <p className="center">Loading…</p>}</section>;

  const inr = (usd: number) => `₹${(usd * data.usdToInr).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const usd = (v: number) => `$${v.toFixed(v < 1 ? 4 : 2)}`;
  const t = data.totals;
  const scans = data.byUser.reduce((s, u) => s + u.scans, 0);
  const drafts = data.byUser.reduce((s, u) => s + u.drafts, 0);
  const maxDayCost = Math.max(0, ...data.byDay.map((d) => d.cost));
  // Cost per service (all its models together), always showing the three services the app can use.
  const byService = ["openai", "gemini", "azure-ocr"].map((provider) => {
    const models = data.byModel.filter((m) => m.provider === provider);
    return {
      provider,
      cost: models.reduce((s, m) => s + m.cost, 0),
      calls: models.reduce((s, m) => s + m.calls, 0),
      models: models.map((m) => m.model),
    };
  });
  const filtered = !!(user || provider || purpose);
  const rangeText = data.range.from === data.range.to ? longDay(data.range.from) : `${longDay(data.range.from)} – ${longDay(data.range.to)}`;
  const setupText =
    data.setup.reader === "azure"
      ? `Azure OCR (${data.setup.ocr}) + OpenAI (${data.setup.model})`
      : data.setup.reader === "openai"
        ? `OpenAI (${data.setup.model}), reading the photo directly`
        : data.setup.reader === "gemini"
          ? `Google Gemini (${data.setup.model})`
          : "No AI set up";

  /** Every call in the range and filters (not just the page shown), as a CSV file. */
  const exportCalls = async () => {
    setExporting(true);
    let all: Call[];
    try {
      const q = filterQuery();
      q.set("limit", "10000");
      all = (await api<CallsPage>("GET", `/admin/api/ai-usage/calls?${q}`)).calls;
    } catch (e) {
      if (e instanceof Expired) onExpired(e.message);
      else setError((e as Error).message);
      return;
    } finally {
      setExporting(false);
    }
    downloadCsv(`nokard-ai-calls-${data.range.from}-to-${data.range.to}.csv`, [
      ["Time", "User", "Purpose", "Service", "Model", "OCR pages", "Photos", "Input tokens", "Output tokens", "Web searches", "Seconds", "Worked", "Error", "Cost (USD)", "Cost (INR)"],
      ...all.map((c) => [
        csvTime(c.at),
        c.username ?? "",
        PURPOSE[c.purpose] ?? c.purpose,
        PROVIDER[c.provider] ?? c.provider,
        c.model,
        c.pages,
        c.images,
        c.input_tokens,
        c.output_tokens,
        c.searches,
        (c.duration_ms / 1000).toFixed(1),
        c.ok ? "yes" : "no",
        c.error ?? "",
        c.cost_usd ?? "",
        c.cost_usd === null ? "" : (c.cost_usd * data.usdToInr).toFixed(4),
      ]),
    ]);
  };

  return (
    <section>
      <div className="head">
        <div>
          <h1>AI usage</h1>
          <p className="muted">
            Every call to an AI service, with who, what for and what it cost. Now reading cards with: <strong>{setupText}</strong>
          </p>
        </div>
      </div>

      <div className="toolbar ai-toolbar">
        <DateFilter range={range} earliest={data.range.earliest} onChange={setRange} />
        <span className="muted range-text">{rangeText}</span>
        {seesAll(me, "ai") && (
          <SearchSelect
            label="User"
            allLabel="All users"
            placeholder="Search users…"
            value={user}
            options={data.options.users.map((u) => ({ value: u.id, label: u.username, sub: u.removed ? "removed" : undefined }))}
            onChange={(v) => setParams({ user: v || null })}
          />
        )}
        <SearchSelect
          label="Service"
          allLabel="All services"
          placeholder="Search services…"
          value={provider}
          options={data.options.providers.map((p) => ({ value: p, label: PROVIDER[p] ?? p }))}
          onChange={(v) => setParams({ provider: v || null })}
        />
        <SearchSelect
          label="Purpose"
          allLabel="All purposes"
          placeholder="Search purposes…"
          value={purpose}
          options={[
            { value: "scan", label: "Card scans" },
            { value: "draft", label: "Follow-up drafts" },
            { value: "search", label: "AI search" },
            { value: "ask", label: "Ask Nitya" },
          ]}
          onChange={(v) => setParams({ purpose: v || null })}
        />
        {filtered && (
          <button className="link" onClick={() => setParams({ user: null, provider: null, purpose: null })}>
            Clear filters
          </button>
        )}
      </div>

      {error && <p className="error">{error}</p>}

      <div className="tiles tiles-4">
        <Tile label="Estimated cost" value={inr(t.cost)} sub={`${usd(t.cost)} · at ₹${data.usdToInr}/$`} />
        <Tile label="AI calls" value={n(t.calls)} sub={t.errors ? `${n(t.errors)} failed` : "none failed"} warn={t.errors > 0} />
        <Tile label="Cards scanned" value={n(scans)} sub={scans ? `${inr(data.byPurpose.find((p) => p.purpose === "scan")?.cost ?? 0)} total` : undefined} />
        <Tile label="Drafts written" value={n(drafts)} />
        <Tile label="Tokens" value={n(t.input_tokens + t.output_tokens)} sub={`${n(t.input_tokens)} in · ${n(t.output_tokens)} out`} />
        <Tile label="OCR pages" value={n(t.pages)} sub={`${n(t.images)} photos sent to AI`} />
        <Tile label="Average time" value={secs(t.avg_ms)} sub="per call" />
        <Tile label="Users" value={n(t.users)} />
      </div>

      <div className="tiles tiles-3">
        {byService.map((sv) => (
          <div key={sv.provider} className="tile" title={sv.models.join(", ")}>
            <div className="tile-label">
              <span className={`svc svc-${sv.provider}`}>{PROVIDER[sv.provider]}</span> cost
            </div>
            <div className="tile-value">{inr(sv.cost)}</div>
            <div className="tile-sub">
              {sv.calls
                ? `${n(sv.calls)} call${sv.calls === 1 ? "" : "s"} · ${usd(sv.cost)}${t.cost ? ` · ${Math.round((sv.cost / t.cost) * 100)}% of total` : ""}`
                : "Not used in this range"}
            </div>
          </div>
        ))}
      </div>

      {t.calls === 0 ? (
        <div className="card">
          <p className="muted">No AI calls in this range{filtered ? " for these filters" : ""}. Calls are logged from now on, each time a card is scanned or a draft is written.</p>
        </div>
      ) : (
        <>
          {me.admin && !user && <OpenAiCompare from={range.from} to={range.to} onExpired={onExpired} />}
          <div className="card list">
            <div className="card-head">
              <div>
                <h2>By service and model</h2>
                <p className="muted">
                  A card scan with Azure is two calls: OCR reads the text, then the model sorts it. Ask Nitya also pays per web search.
                </p>
              </div>
            </div>
            <table className="compact">
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Model</th>
                  <th className="num">Calls</th>
                  <th className="num">Failed</th>
                  <th className="num">Pages / photos / searches</th>
                  <th className="num">Tokens in / out</th>
                  <th className="num">Avg time</th>
                  <th className="num">Cost</th>
                </tr>
              </thead>
              <tbody>
                {data.byModel.map((m) => (
                  <tr key={`${m.provider}/${m.model}`}>
                    <td>
                      <span className={`svc svc-${m.provider}`}>{PROVIDER[m.provider] ?? m.provider}</span>
                    </td>
                    <td className="mono">{m.model}</td>
                    <td className="num">{n(m.calls)}</td>
                    <td className="num">{m.errors ? <span className="bad">{n(m.errors)}</span> : "—"}</td>
                    <td className="num">
                      {m.provider === "azure-ocr" ? `${n(m.pages)} pages` : `${n(m.images)} photos`}
                      {m.searches ? ` · ${n(m.searches)} searches` : ""}
                    </td>
                    <td className="num">{m.input_tokens || m.output_tokens ? `${n(m.input_tokens)} / ${n(m.output_tokens)}` : "—"}</td>
                    <td className="num">{secs(m.avg_ms)}</td>
                    <td className="num">
                      <strong>{inr(m.cost)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="ai-grid">
            <div className="card list">
              <div className="card-head">
                <h2>By purpose</h2>
              </div>
              <table className="compact">
                <thead>
                  <tr>
                    <th>Purpose</th>
                    <th className="num">Calls</th>
                    <th className="num">Avg time</th>
                    <th className="num">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byPurpose.map((p) => (
                    <tr key={p.purpose}>
                      <td>{PURPOSE[p.purpose] ?? p.purpose}</td>
                      <td className="num">{n(p.calls)}</td>
                      <td className="num">{secs(p.avg_ms)}</td>
                      <td className="num">
                        <strong>{inr(p.cost)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card list">
              <div className="card-head">
                <h2>Cost per day</h2>
              </div>
              <table className="compact">
                <tbody>
                  {data.byDay.map((d) => (
                    <tr key={d.day}>
                      <td className="day-col">{longDay(d.day)}</td>
                      <td className="bar-col">
                        <span className="cost-bar" style={{ width: `${maxDayCost ? Math.max(2, (d.cost / maxDayCost) * 100) : 0}%` }} />
                      </td>
                      <td className="num">{n(d.calls)} calls</td>
                      <td className="num">
                        <strong>{inr(d.cost)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card list">
            <div className="card-head">
              <div>
                <h2>By user</h2>
                <p className="muted">Click a name to open their details.</p>
              </div>
            </div>
            <table className="compact">
              <thead>
                <tr>
                  <th>User</th>
                  <th className="num">Scans</th>
                  <th className="num">Drafts</th>
                  <th className="num">AI calls</th>
                  <th className="num">Failed</th>
                  <th className="num">Tokens</th>
                  <th className="num">Cost</th>
                  <th>Last used</th>
                </tr>
              </thead>
              <tbody>
                {data.byUser.slice((userPage - 1) * USER_PAGE, userPage * USER_PAGE).map((u) => (
                  <tr key={u.user_id ?? `name:${u.username ?? "-"}`}>
                    <td>
                      {u.username && can(me, "users") ? (
                        <Link href={`/admin/users/${encodeURIComponent(u.username)}`} className="user-link" title="Open their details">
                          {u.username}
                        </Link>
                      ) : u.username ? (
                        u.username
                      ) : (
                        <span className="muted">(no user)</span>
                      )}
                      {u.removed && <span className="muted"> (removed)</span>}
                    </td>
                    <td className="num">{n(u.scans)}</td>
                    <td className="num">{n(u.drafts)}</td>
                    <td className="num">{n(u.calls)}</td>
                    <td className="num">{u.errors ? <span className="bad">{n(u.errors)}</span> : "—"}</td>
                    <td className="num">{n(u.input_tokens + u.output_tokens)}</td>
                    <td className="num">
                      <strong>{inr(u.cost)}</strong>
                    </td>
                    <td title={new Date(u.last_at).toLocaleString()}>{timeAgo(u.last_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data.byUser.length > USER_PAGE && (
              <div className="pager">
                <span className="muted">
                  {n((userPage - 1) * USER_PAGE + 1)}–{n(Math.min(userPage * USER_PAGE, data.byUser.length))} of {n(data.byUser.length)} users
                </span>
                <Pages page={userPage} count={Math.ceil(data.byUser.length / USER_PAGE)} onPage={setUserPage} />
              </div>
            )}
          </div>

          <div className="card list">
            <div className="card-head">
              <div>
                <h2>Calls</h2>
                <p className="muted">Every call in this range, newest first.</p>
              </div>
              <button onClick={exportCalls} disabled={exporting}>
                {exporting ? "Exporting…" : "Export CSV"}
              </button>
            </div>
            <table className="compact ai-calls">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>User</th>
                  <th>Purpose</th>
                  <th>Service · model</th>
                  <th className="num">Used</th>
                  <th className="num">Time</th>
                  <th className="num">Cost</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {calls?.calls.map((c) => (
                  <tr key={c.id}>
                    <td title={new Date(c.at).toLocaleString()}>{timeAgo(c.at)}</td>
                    <td>{c.username ?? <span className="muted">—</span>}</td>
                    <td>{PURPOSE[c.purpose] ?? c.purpose}</td>
                    <td>
                      <span className={`svc svc-${c.provider}`}>{PROVIDER[c.provider] ?? c.provider}</span> <span className="mono">{c.model}</span>
                    </td>
                    <td className="num">
                      {c.provider === "azure-ocr"
                        ? `${n(c.pages)} page${c.pages === 1 ? "" : "s"}`
                        : `${n(c.input_tokens)} + ${n(c.output_tokens)} tok${c.images ? ` · ${c.images} photo${c.images === 1 ? "" : "s"}` : ""}${
                            c.searches ? ` · ${c.searches} search${c.searches === 1 ? "" : "es"}` : ""
                          }`}
                    </td>
                    <td className="num">{secs(c.duration_ms)}</td>
                    <td className="num">{c.cost_usd === null ? "—" : inr(c.cost_usd)}</td>
                    <td>
                      {c.ok ? (
                        <span className="pay paid">OK</span>
                      ) : (
                        <span className="pay failed" title={c.error ?? ""}>
                          Failed
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {calls && calls.total > PAGE && (
              <div className="pager">
                <span className="muted">
                  {n(offset + 1)}–{n(Math.min(offset + PAGE, calls.total))} of {n(calls.total)}
                </span>
                <Pages page={offset / PAGE + 1} count={Math.ceil(calls.total / PAGE)} onPage={(pg) => setOffset((pg - 1) * PAGE)} />
              </div>
            )}
          </div>
          <p className="muted small">
            Costs are estimates from list prices (₹ at {data.usdToInr} per US dollar, set with USD_TO_INR), including web search fees (OpenAI $10 per
            1,000 searches; Gemini 2.5 searches counted as free, within Google's 1,500 a day). A model missing from the price list shows "—". The exact
            bill is in the Azure, OpenAI or Google console.
          </p>
        </>
      )}
    </section>
  );
}

function Tile({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {sub && <div className={warn ? "tile-sub bad" : "tile-sub"}>{sub}</div>}
    </div>
  );
}
