"use client";

/**
 * Reports: the app's numbers for any range up to a year, by day, week or month, each compared with the period just
 * before it. Click a number to chart it. Breakdowns: revenue by plan, what new users went on to do, top users.
 * Export as CSV, or print (and save as PDF).
 */
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Expired, api, rupees, useAdmin, seesAll } from "./client";
import { downloadCsv } from "./csv";
import { DateFilter, type Preset, longDay, rangeFromParams, ymd } from "./DateRange";
import { Pages } from "./Pages";
import { SearchSelect } from "./SearchSelect";

type Metric = "newUsers" | "activeUsers" | "scans" | "cardsSaved" | "revenue" | "purchases" | "gst" | "aiCost" | "emailsSent" | "emailsFailed";
type Totals = Record<Metric, number>;
type Group = "day" | "week" | "month";
type Bucket = Totals & { key: string; from: string; to: string };
type Report = {
  range: { from: string; to: string; days: number; group: Group; usageFrom: string };
  previous: { from: string; to: string };
  totals: Totals;
  previousTotals: Totals;
  buckets: Bucket[];
  now: { appUsers: number; onPlan: number };
  revenueByPlan: { plan: string; purchases: number; revenue: number; gst: number }[];
  topUsers: { username: string; name: string | null; scans: number; cardsSaved: number; revenue: number; aiCost: number; removed: boolean }[];
  funnel: { signedUp: number; scanned: number; saved: number; paid: number };
  signups: { google: number; password: number };
  scanErrors: { current: number; previous: number };
};

const PRESETS: readonly Preset[] = [
  { key: "7d", label: "Last 7 days", days: 7 },
  { key: "30d", label: "Last 30 days", days: 30 },
  { key: "90d", label: "Last 90 days", days: 90 },
  { key: "6m", label: "Last 6 months", days: 182 },
  { key: "12m", label: "Last 12 months", days: 365 },
];
const DEFAULT = "30d";

const n = (v: number) => v.toLocaleString("en-IN");
const inr = (v: number) => `₹${v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Each number: its name, how it's written, and whether going up is good news (for the change arrow's colour). */
const METRIC: Record<Metric, { label: string; chart: string; fmt: (v: number) => string; upIsGood: boolean | null; usage?: boolean }> = {
  newUsers: { label: "New users", chart: "New users", fmt: n, upIsGood: true },
  activeUsers: { label: "Active users", chart: "Active users", fmt: n, upIsGood: true, usage: true },
  scans: { label: "Scans", chart: "Scans", fmt: n, upIsGood: true, usage: true },
  cardsSaved: { label: "Cards saved", chart: "Cards saved", fmt: n, upIsGood: true },
  revenue: { label: "Revenue (incl. GST)", chart: "Revenue", fmt: rupees, upIsGood: true },
  purchases: { label: "Plans bought", chart: "Plans bought", fmt: n, upIsGood: true },
  gst: { label: "GST collected", chart: "GST collected", fmt: rupees, upIsGood: null },
  aiCost: { label: "AI cost (estimate)", chart: "AI cost", fmt: inr, upIsGood: false },
  emailsSent: { label: "Emails sent", chart: "Emails sent", fmt: n, upIsGood: null },
  emailsFailed: { label: "Emails failed", chart: "Emails failed", fmt: n, upIsGood: false },
};
const TILES: Metric[] = ["newUsers", "activeUsers", "scans", "cardsSaved", "revenue", "purchases", "aiCost", "emailsSent"];
const CHARTABLE: Metric[] = ["newUsers", "activeUsers", "scans", "cardsSaved", "revenue", "purchases", "gst", "aiCost", "emailsSent", "emailsFailed"];
const GROUP_LABEL: Record<Group, string> = { day: "day", week: "week", month: "month" };

const shortDay = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const monthName = (date: string, long = false) =>
  new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { month: long ? "long" : "short", year: long ? "numeric" : undefined });

/** A bucket's name: "3 Dec", "Week of 30 Nov", "December 2026"; short for the axis. */
function bucketName(b: Bucket, group: Group, short = false): string {
  if (group === "day") return shortDay(b.from);
  if (group === "month") return short ? monthName(b.key) : monthName(b.key, true);
  return short ? shortDay(b.from) : `${shortDay(b.from)} – ${shortDay(b.to)}`;
}

function rangeText(from: string, to: string) {
  return from === to ? longDay(from) : `${longDay(from)} – ${longDay(to)}`;
}

/** The change from the previous period, as words (never colour alone). */
function change(cur: number, prev: number, upIsGood: boolean | null): { text: string; tone: "good" | "bad" | "flat" } {
  if (cur === prev) return { text: prev === 0 ? "None in either period" : "No change", tone: "flat" };
  if (prev === 0) return { text: "None in the previous period", tone: "flat" };
  const pct = ((cur - prev) / prev) * 100;
  const up = pct > 0;
  const shown = Math.abs(pct) >= 10 ? Math.round(Math.abs(pct)) : Math.abs(pct).toFixed(1);
  const tone = upIsGood === null ? "flat" : up === upIsGood ? "good" : "bad";
  return { text: `${up ? "▲" : "▼"} ${shown}% vs previous`, tone };
}

/** Users per page in the Top users list. */
const USER_PAGE = 10;

export default function ReportsView() {
  const { me, onExpired } = useAdmin();
  /** A role with own data sees only the signed-in person's numbers: no sign-ups, active users, funnel or top users. */
  const all = seesAll(me, "reports");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const range = rangeFromParams(new URLSearchParams(params.toString()), PRESETS, DEFAULT);
  const groupParam = params.get("group") as Group | null;
  const metric = (CHARTABLE.includes(params.get("chart") as Metric) ? params.get("chart") : "scans") as Metric;
  const [data, setData] = useState<Report | null>(null);
  // Page of the Users list; new numbers (another range or grouping) start it again at 1.
  const [userPage, setUserPage] = useState(1);
  useEffect(() => setUserPage(1), [data]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const q = new URLSearchParams({ from: range.from, to: range.to });
      if (groupParam) q.set("group", groupParam);
      setData(await api<Report>("GET", `/admin/api/reports?${q}`));
    } catch (e) {
      if (e instanceof Expired) onExpired(e.message);
      else setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onExpired, range.from, range.to, groupParam]);

  useEffect(() => {
    void load();
  }, [load]);

  const setParams = (next: Record<string, string | null>) => {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) v === null ? q.delete(k) : q.set(k, v);
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const setRange = (r: { key: string; from?: string; to?: string }) =>
    setParams(
      r.key === "custom"
        ? { range: "custom", from: r.from!, to: r.to!, group: null }
        : { range: r.key === DEFAULT ? null : r.key, from: null, to: null, group: null },
    );

  if (!data) return <section>{error ? <p className="error">{error}</p> : <p className="center">Loading…</p>}</section>;

  const t = data.totals;
  const p = data.previousTotals;
  const group = data.range.group;
  const earliest = ymd(new Date(Date.now() - 365 * 86400_000));
  const usageCut = data.range.from < data.range.usageFrom;
  const fileSuffix = `${data.range.from}_to_${data.range.to}`;

  const exportPeriods = () =>
    downloadCsv(`nokard-report-${group}-${fileSuffix}.csv`, [
      ["Period", "From", "To", ...CHARTABLE.map((m) => (m === "revenue" || m === "gst" ? `${METRIC[m].label} (₹)` : m === "aiCost" ? "AI cost (₹)" : METRIC[m].label))],
      ...data.buckets.map((b) => [
        bucketName(b, group),
        b.from,
        b.to,
        ...CHARTABLE.map((m) => (m === "revenue" || m === "gst" ? b[m] / 100 : b[m])),
      ]),
      ["Total", data.range.from, data.range.to, ...CHARTABLE.map((m) => (m === "revenue" || m === "gst" ? t[m] / 100 : t[m]))],
      ["Previous period", data.previous.from, data.previous.to, ...CHARTABLE.map((m) => (m === "revenue" || m === "gst" ? p[m] / 100 : p[m]))],
    ]);
  const exportUsers = () =>
    downloadCsv(`nokard-top-users-${fileSuffix}.csv`, [
      ["Username", "Name", "Scans", "Cards saved", "Paid (₹)", "AI cost (₹)", "Removed"],
      ...data.topUsers.map((u) => [u.username, u.name ?? "", u.scans, u.cardsSaved, u.revenue / 100, u.aiCost, u.removed ? "yes" : ""]),
    ]);
  const exportPlans = () =>
    downloadCsv(`nokard-revenue-by-plan-${fileSuffix}.csv`, [
      ["Plan", "Purchases", "Revenue incl. GST (₹)", "GST (₹)"],
      ...data.revenueByPlan.map((r) => [r.plan, r.purchases, r.revenue / 100, r.gst / 100]),
    ]);

  return (
    <section className="reports">
      <div className="head">
        <div>
          <h1>Reports</h1>
          <p className="muted">
            {all
              ? `How NoKard is doing over time, compared with the period before. Right now: ${n(data.now.appUsers)} app users, ${n(data.now.onPlan)} on a plan.`
              : "Your own numbers over time, compared with the period before."}
          </p>
        </div>
        <div className="rp-actions">
          <ExportMenu onPeriods={exportPeriods} onUsers={exportUsers} onPlans={exportPlans} group={group} />
          <button className="btn-icon" onClick={() => window.print()}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v7H6z" />
            </svg>
            Print / PDF
          </button>
        </div>
      </div>

      <div className="toolbar rp-filters">
        <DateFilter range={range} earliest={earliest} onChange={setRange} presets={PRESETS} />
        <span className="muted range-text">
          {rangeText(data.range.from, data.range.to)} · compared with {rangeText(data.previous.from, data.previous.to)}
        </span>
        <span className="seg rp-group" role="radiogroup" aria-label="Group by">
          {(["day", "week", "month"] as const).map((g) => (
            <button key={g} type="button" role="radio" aria-checked={group === g} className={group === g ? "on" : undefined} onClick={() => setParams({ group: g })}>
              By {g}
            </button>
          ))}
        </span>
      </div>
      <p className="rp-print-range">
        {rangeText(data.range.from, data.range.to)}, compared with {rangeText(data.previous.from, data.previous.to)}
      </p>
      {error && <p className="error">{error}</p>}
      {usageCut && (
        <div className="card notice rp-note">
          Scans and active users are kept for 120 days, so they&apos;re counted from {longDay(data.range.usageFrom)}. Everything else covers the whole range.
        </div>
      )}

      <div className={loading ? "dash-body loading" : "dash-body"} aria-busy={loading}>
        <div className="tiles tiles-4">
          {TILES.filter((m) => all || (m !== "newUsers" && m !== "activeUsers")).map((m) => {
            const c = change(t[m], p[m], METRIC[m].upIsGood);
            const sub =
              m === "scans" && data.scanErrors.current
                ? `${n(data.scanErrors.current)} couldn't be read`
                : m === "emailsSent" && t.emailsFailed
                  ? `${n(t.emailsFailed)} failed`
                  : m === "revenue" && t.gst
                    ? `${rupees(t.gst)} GST`
                    : m === "newUsers" && t.newUsers
                      ? `${n(data.signups.google)} with Google · ${n(data.signups.password)} with a password`
                      : null;
            return (
              <button
                key={m}
                type="button"
                className={metric === m ? "tile rp-tile on" : "tile rp-tile"}
                aria-pressed={metric === m}
                title="Show on the chart"
                onClick={() => setParams({ chart: m === "scans" ? null : m })}
              >
                <span className="tile-label">{METRIC[m].label}</span>
                <span className="tile-value">{METRIC[m].fmt(t[m])}</span>
                <span className={`rp-change ${c.tone}`}>{c.text}</span>
                {sub && <span className="tile-sub">{sub}</span>}
                <span className="tile-sub rp-prev">Previous: {METRIC[m].fmt(p[m])}</span>
              </button>
            );
          })}
        </div>

        <TrendChart buckets={data.buckets} metric={metric} group={group} onMetric={(m) => setParams({ chart: m === "scans" ? null : m })} />

        <div className="ai-grid rp-grid">
          <div className="card list">
            <div className="card-head">
              <div>
                <h2>Revenue by plan</h2>
                <p className="muted">Paid purchases in this range, GST included.</p>
              </div>
            </div>
            {data.revenueByPlan.length === 0 ? (
              <p className="muted pad">No plans bought in this range.</p>
            ) : (
              <table className="compact">
                <thead>
                  <tr>
                    <th>Plan</th>
                    <th className="num">Bought</th>
                    <th className="num">Revenue</th>
                    <th className="num">GST</th>
                    <th className="rp-share-col">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {data.revenueByPlan.map((r) => {
                    const share = t.revenue ? Math.round((r.revenue / t.revenue) * 100) : 0;
                    return (
                      <tr key={r.plan}>
                        <td>
                          <strong>{r.plan}</strong>
                        </td>
                        <td className="num">{n(r.purchases)}</td>
                        <td className="num">
                          <strong>{rupees(r.revenue)}</strong>
                        </td>
                        <td className="num">{rupees(r.gst)}</td>
                        <td className="rp-share-col">
                          <span className="rp-share">
                            <span className="rp-share-bar" style={{ width: `${Math.max(share, 2)}%` }} />
                          </span>
                          <span className="rp-share-text">{share}%</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {all && (
            <div className="card">
              <div className="card-head">
                <div>
                  <h2>New users: what they did next</h2>
                  <p className="muted">People who signed up in this range, and how many have since scanned, saved and paid.</p>
                </div>
              </div>
              <Funnel f={data.funnel} />
            </div>
          )}
        </div>

        {all && (
          <div className="card list">
            <div className="card-head">
              <div>
                <h2>Top users</h2>
                <p className="muted">Everyone who scanned in this range, most scans first. Click a name to open their details.</p>
              </div>
            </div>
            {data.topUsers.length === 0 ? (
              <p className="muted pad">No scans in this range{usageCut ? " (scans are kept for 120 days)" : ""}.</p>
            ) : (
              <table className="compact">
                <thead>
                  <tr>
                    <th>User</th>
                    <th className="num">Scans</th>
                    <th className="num">Cards saved</th>
                    <th className="num">Paid</th>
                    <th className="num">AI cost</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topUsers.slice((userPage - 1) * USER_PAGE, userPage * USER_PAGE).map((u) => (
                    <tr key={u.username}>
                      <td>
                        <Link href={`/admin/users/${encodeURIComponent(u.username)}`} className="user-link">
                          {u.name || u.username}
                        </Link>
                        {u.removed && <span className="badge off rp-removed">REMOVED</span>}
                        {u.name && <div className="name">{u.username}</div>}
                      </td>
                      <td className="num">
                        <strong>{n(u.scans)}</strong>
                      </td>
                      <td className="num">{n(u.cardsSaved)}</td>
                      <td className="num">{u.revenue ? rupees(u.revenue) : "—"}</td>
                      <td className="num">{u.aiCost ? inr(u.aiCost) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {data.topUsers.length > USER_PAGE && (
              <div className="pager">
                <span className="muted">
                  {n((userPage - 1) * USER_PAGE + 1)}–{n(Math.min(userPage * USER_PAGE, data.topUsers.length))} of {n(data.topUsers.length)} users
                </span>
                <Pages page={userPage} count={Math.ceil(data.topUsers.length / USER_PAGE)} onPage={setUserPage} />
              </div>
            )}
          </div>
        )}
      </div>

      <p className="muted small-line">
        Dates are the server&apos;s calendar days. Revenue counts paid purchases on the day they were paid. AI cost is an estimate from list prices; the
        exact bill is in each provider&apos;s console. Active users are people who opened the app at least once in the period.
      </p>
    </section>
  );
}

/** Signed up → scanned → saved a card → bought a plan: bars sized against everyone who signed up. */
function Funnel({ f }: { f: Report["funnel"] }) {
  if (!f.signedUp) return <p className="muted">Nobody signed up in this range.</p>;
  const steps = [
    { label: "Signed up", value: f.signedUp },
    { label: "Scanned a card", value: f.scanned },
    { label: "Saved a card", value: f.saved },
    { label: "Bought a plan", value: f.paid },
  ];
  return (
    <ol className="rp-funnel">
      {steps.map((s, i) => {
        const pct = Math.round((s.value / f.signedUp) * 100);
        return (
          <li key={s.label}>
            <div className="rp-funnel-top">
              <span>{s.label}</span>
              <span>
                <strong>{n(s.value)}</strong>
                {i > 0 && <span className="muted-inline"> · {pct}%</span>}
              </span>
            </div>
            <span className="rp-funnel-track" aria-hidden="true">
              <span className="rp-funnel-bar" style={{ width: `${s.value ? Math.max(pct, 2) : 0}%` }} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function ExportMenu({ onPeriods, onUsers, onPlans, group }: { onPeriods: () => void; onUsers: () => void; onPlans: () => void; group: Group }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const pick = (fn: () => void) => () => {
    fn();
    setOpen(false);
  };
  return (
    <div className="menu-wrap" ref={ref}>
      <button className="btn-icon" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        Export CSV
        <svg className="chev-down" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="menu menu-right" role="menu">
          <button role="menuitem" className="menu-item" onClick={pick(onPeriods)}>
            <strong>Every {GROUP_LABEL[group]}</strong>
            <span>One row per {GROUP_LABEL[group]} with every number, plus the totals and the previous period</span>
          </button>
          <button role="menuitem" className="menu-item" onClick={pick(onPlans)}>
            <strong>Revenue by plan</strong>
            <span>Purchases, revenue and GST for each plan</span>
          </button>
          <button role="menuitem" className="menu-item" onClick={pick(onUsers)}>
            <strong>Top users</strong>
            <span>Scans, cards saved, payments and AI cost</span>
          </button>
        </div>
      )}
    </div>
  );
}

/** Rounds the axis top up to a clean number (1, 2, 5 × 10ⁿ steps). */
function niceMax(max: number): { top: number; step: number } {
  if (max <= 4) return { top: 4, step: 1 };
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  return { top: Math.ceil(max / step) * step, step };
}

/** Compact axis numbers: 1.2k, 3.4L for money in rupees. */
function axisLabel(v: number, metric: Metric): string {
  const money = metric === "revenue" || metric === "gst";
  const x = money ? v / 100 : v;
  const pre = money || metric === "aiCost" ? "₹" : "";
  if (x >= 100000) return `${pre}${(x / 100000).toFixed(x % 100000 ? 1 : 0)}L`;
  if (x >= 1000) return `${pre}${(x / 1000).toFixed(x % 1000 ? 1 : 0)}k`;
  return `${pre}${Number.isInteger(x) ? x : x.toFixed(1)}`;
}

/** One number over time: bars from a shared baseline, a tooltip on hover, and a table view. */
function TrendChart({ buckets, metric, group, onMetric }: { buckets: Bucket[]; metric: Metric; group: Group; onMetric: (m: Metric) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(760);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [asTable]);

  const M = METRIC[metric];
  const values = buckets.map((b) => b[metric]);
  const H = W < 480 ? 210 : 250;
  const pad = { top: 22, right: 8, bottom: 28, left: 52 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const max = Math.max(0, ...values);
  const { top, step } = niceMax(max);
  const band = plotW / buckets.length;
  const barW = Math.max(1, Math.min(32, band - Math.max(2, band * 0.3)));
  const y = (v: number) => pad.top + plotH - (v / top) * plotH;
  const peak = max > 0 ? values.indexOf(max) : -1;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const every = Math.max(1, Math.ceil((group === "week" ? 64 : 56) / band));
  const hovered = hover === null ? null : buckets[hover];
  const title = `${M.chart} by ${GROUP_LABEL[group]}`;

  return (
    <div className="card rp-chart">
      <div className="card-head">
        <div>
          <h2>{title}</h2>
          <p className="muted">Pick a number above, or here, to chart it.</p>
        </div>
        <div className="rp-chart-tools">
          <SearchSelect
            label="Number to chart"
            placeholder="Search numbers…"
            value={metric}
            options={CHARTABLE.map((m) => ({ value: m, label: METRIC[m].chart }))}
            onChange={(v) => onMetric(v as Metric)}
          />
          <button className="link" onClick={() => setAsTable((v) => !v)}>
            {asTable ? "Show chart" : "Show as table"}
          </button>
        </div>
      </div>

      {asTable ? (
        <table className="compact">
          <thead>
            <tr>
              <th>{group === "day" ? "Day" : group === "week" ? "Week" : "Month"}</th>
              <th className="num">{M.chart}</th>
            </tr>
          </thead>
          <tbody>
            {[...buckets].reverse().map((b) => (
              <tr key={b.key}>
                <td>{bucketName(b, group)}</td>
                <td className="num">{M.fmt(b[metric])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="chart" ref={box} onMouseLeave={() => setHover(null)}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. Highest: ${M.fmt(max)}.`}>
            {ticks.map((v) => (
              <g key={v}>
                <line x1={pad.left} x2={W - pad.right} y1={y(v)} y2={y(v)} className="grid" />
                <text x={pad.left - 8} y={y(v)} dy="0.32em" textAnchor="end" className="axis">
                  {axisLabel(v, metric)}
                </text>
              </g>
            ))}
            {buckets.map((b, i) => {
              const v = b[metric];
              const cx = pad.left + band * i + band / 2;
              const h = (v / top) * plotH;
              const x = cx - barW / 2;
              const yTop = pad.top + plotH - h;
              const r = Math.min(4, h, barW / 2);
              const fromEnd = buckets.length - 1 - i;
              return (
                <g key={b.key}>
                  {h > 0 && (
                    <path
                      className={hover === i ? "bar on" : "bar"}
                      d={`M${x},${pad.top + plotH} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + barW - r} Q${x + barW},${yTop} ${x + barW},${yTop + r} V${pad.top + plotH} Z`}
                    />
                  )}
                  {i === peak && (
                    <text x={cx} y={yTop - 6} textAnchor="middle" className="value">
                      {M.fmt(v)}
                    </text>
                  )}
                  {fromEnd % every === 0 && (fromEnd >= every || i === buckets.length - 1) && (
                    <text x={cx} y={H - 8} textAnchor={cx + 28 > W ? "end" : cx - 28 < pad.left ? "start" : "middle"} className="axis">
                      {bucketName(b, group, true)}
                    </text>
                  )}
                  <rect
                    x={pad.left + band * i}
                    y={pad.top}
                    width={band}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    tabIndex={0}
                    aria-label={`${bucketName(b, group)}: ${M.fmt(v)}`}
                  />
                </g>
              );
            })}
            <line x1={pad.left} x2={W - pad.right} y1={pad.top + plotH} y2={pad.top + plotH} className="baseline" />
          </svg>
          {hovered && hover !== null && (
            <div
              className="tooltip"
              style={{ left: `${((pad.left + band * hover + band / 2) / W) * 100}%`, top: `${(y(hovered[metric]) / H) * 100}%` }}
            >
              <strong>{bucketName(hovered, group)}</strong>
              <div>
                <span className="key" /> {M.chart}: {M.fmt(hovered[metric])}
              </div>
              {group !== "day" && hovered.from !== hovered.to && (
                <div className="muted-line">
                  {longDay(hovered.from)} – {longDay(hovered.to)}
                </div>
              )}
            </div>
          )}
          {max === 0 && <p className="chart-empty">Nothing in this period.</p>}
        </div>
      )}
    </div>
  );
}
