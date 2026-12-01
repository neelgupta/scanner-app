"use client";

/** Dashboard: how the app is being used (counts only; card details stay in each user's Google Sheet). */
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Expired, api, fmtDate, timeAgo, useAdmin } from "./client";
import { csvTime, downloadCsv } from "./csv";

type Day = { date: string; scans: number; scanErrors: number; drafts: number; active: number };
type UserRow = {
  username: string;
  name: string | null;
  created: string;
  lastSeen: string | null;
  lastLogin: string | null;
  lastScan: string | null;
  scansInRange: number;
  scansTotal: number;
};
type Stats = {
  since: string;
  range: { from: string; to: string; days: number; earliest: string };
  totals: {
    appUsers: number;
    activeUsers: number;
    scans: number;
    scanErrors: number;
    drafts: number;
    busiestDay: Day;
  };
  days: Day[];
  users: UserRow[];
  server: { reader: string; readerOk: boolean; publicUrl: string | null; scansPerHour: number; appBuilt: string | null };
};

const fmt = (n: number) => n.toLocaleString();

// ---------- Date range ----------

const PRESETS = [
  { key: "today", label: "Today", days: 1 },
  { key: "7d", label: "Last 7 days", days: 7 },
  { key: "14d", label: "Last 14 days", days: 14 },
  { key: "30d", label: "Last 30 days", days: 30 },
  { key: "90d", label: "Last 90 days", days: 90 },
] as const;
const DEFAULT_RANGE = "14d";
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Local calendar date "YYYY-MM-DD". */
function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return ymd(d);
}

type Range = { key: string; from: string; to: string; label: string };

/** The range from the address: ?range=7d, or ?range=custom&from=…&to=… (default: last 14 days). */
function rangeFromParams(params: URLSearchParams): Range {
  const key = params.get("range") ?? DEFAULT_RANGE;
  const preset = PRESETS.find((p) => p.key === key);
  if (preset) return { key, from: daysAgo(preset.days - 1), to: daysAgo(0), label: preset.label };
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  if (key === "custom" && DATE.test(from) && DATE.test(to) && from <= to) {
    return { key, from, to, label: `${longDay(from)} – ${longDay(to)}` };
  }
  const d = PRESETS.find((p) => p.key === DEFAULT_RANGE)!;
  return { key: d.key, from: daysAgo(d.days - 1), to: daysAgo(0), label: d.label };
}

export default function DashboardView() {
  const { onExpired } = useAdmin();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const range = rangeFromParams(new URLSearchParams(params.toString()));
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setStats(await api<Stats>("GET", `/admin/api/stats?from=${range.from}&to=${range.to}`));
    } catch (e) {
      if (e instanceof Expired) onExpired(e.message);
      else setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onExpired, range.from, range.to]);

  useEffect(() => {
    load();
  }, [load]);

  const setRange = (next: { key: string; from?: string; to?: string }) => {
    const q = new URLSearchParams();
    if (next.key === "custom") {
      q.set("range", "custom");
      q.set("from", next.from!);
      q.set("to", next.to!);
    } else if (next.key !== DEFAULT_RANGE) {
      q.set("range", next.key);
    }
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  if (!stats) return <section>{error ? <p className="error">{error}</p> : <p className="center">Loading…</p>}</section>;

  const t = stats.totals;
  const users = [...stats.users].sort((a, b) => (b.lastSeen ?? "").localeCompare(a.lastSeen ?? ""));
  const perDay = stats.range.days ? t.scans / stats.range.days : 0;
  const rangeText = stats.range.days === 1 ? longDay(stats.range.from) : `${longDay(stats.range.from)} – ${longDay(stats.range.to)}`;

  return (
    <section>
      <div className="head">
        <div>
          <h1>Dashboard</h1>
          <p className="muted">How the app is being used. Counted since {fmtDate(stats.since)}.</p>
        </div>
      </div>

      <div className="filters">
        <DateFilter range={range} earliest={stats.range.earliest} onChange={setRange} />
        {range.key !== "custom" && <span className="muted range-text">{rangeText}</span>}
        <div className="filter-actions">
          <ExportMenu stats={stats} />
          <button onClick={load} disabled={loading}>
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}

      {/* While new numbers load, the old ones stay in place, faded (no jump). */}
      <div className={loading ? "dash-body loading" : "dash-body"} aria-busy={loading}>
        <div className="tiles">
          <Tile label="App users" value={t.appUsers} sub="All accounts" />
          <Tile label="Active users" value={t.activeUsers} sub={t.appUsers ? `of ${fmt(t.appUsers)} used the app` : undefined} />
          <Tile label="Scans" value={t.scans} sub={`${perDay < 10 ? perDay.toFixed(1) : Math.round(perDay)} per day on average`} />
          <Tile label="Couldn't be read" value={t.scanErrors} sub={t.scans + t.scanErrors ? `${Math.round((t.scanErrors / (t.scans + t.scanErrors)) * 100)}% of attempts` : undefined} />
          <Tile label="AI drafts" value={t.drafts} sub="Follow-up messages" />
          <Tile
            label="Busiest day"
            value={t.busiestDay?.scans ?? 0}
            sub={t.busiestDay && t.busiestDay.scans > 0 ? `scans on ${longDay(t.busiestDay.date)}` : "No scans yet"}
          />
        </div>

        <ScansChart days={stats.days} subtitle={`${range.label}, all users`} today={ymd(new Date())} />

        <div className="card list">
          <div className="card-head">
            <h2>User activity</h2>
            <Link href="/admin/users" className="small-link">
              Manage users →
            </Link>
          </div>
          {users.length === 0 ? (
            <p className="muted pad">No app users yet. Add one on the Users page.</p>
          ) : (
            <table className="activity">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Last active</th>
                  <th className="num">Scans in period</th>
                  <th className="num">Total scans</th>
                  <th>Last scan</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.username}>
                    <td>
                      <strong>{u.username}</strong>
                      {u.name && <div className="name">{u.name}</div>}
                    </td>
                    <td>{timeAgo(u.lastSeen)}</td>
                    <td className="num">{fmt(u.scansInRange)}</td>
                    <td className="num">{fmt(u.scansTotal)}</td>
                    <td>{timeAgo(u.lastScan)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* <div className="card">
        <h2>Server</h2>
        <dl className="facts">
          <dt>Card reading</dt>
          <dd>
            <span className={stats.server.readerOk ? "status ok" : "status bad"}>{stats.server.readerOk ? "✓" : "!"}</span>{" "}
            {stats.server.reader}
          </dd>
          <dt>Public address</dt>
          <dd>{stats.server.publicUrl ?? "Not set (PUBLIC_URL in .env)"}</dd>
          <dt>Scan limit</dt>
          <dd>{stats.server.scansPerHour} scans per user per hour</dd>
          <dt>Android app</dt>
          <dd>
            {stats.server.appBuilt ? (
              <>
                Built {fmtDate(stats.server.appBuilt)} · <a href="/app.apk">Download</a>
              </>
            ) : (
              "Not built yet"
            )}
          </dd>
        </dl>
      </div> */}
      <p className="muted small">
        Only counts are kept, for 120 days. Card details and photos stay in each user&apos;s own Google Sheet and Drive.
      </p>
    </section>
  );
}

/** Export menu: the daily totals or the per-user activity for the chosen range, as CSV files. */
function ExportMenu({ stats }: { stats: Stats }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const { from, to } = stats.range;
  const suffix = from === to ? from : `${from}_to_${to}`;

  const exportDaily = () => {
    downloadCsv(`nocard-daily-${suffix}.csv`, [
      ["Date", "Scans", "Couldn't be read", "AI drafts", "Active users"],
      ...stats.days.map((d) => [d.date, d.scans, d.scanErrors, d.drafts, d.active]),
      ["Total", stats.totals.scans, stats.totals.scanErrors, stats.totals.drafts, stats.totals.activeUsers],
    ]);
    setOpen(false);
  };

  const exportUsers = () => {
    const users = [...stats.users].sort((a, b) => a.username.localeCompare(b.username));
    downloadCsv(`nocard-users-${suffix}.csv`, [
      ["Username", "Full name", "Account created", "Last active", "Last scan", `Scans ${from} to ${to}`, "Total scans"],
      ...users.map((u) => [
        u.username,
        u.name ?? "",
        csvTime(u.created),
        csvTime(u.lastSeen),
        csvTime(u.lastScan),
        u.scansInRange,
        u.scansTotal,
      ]),
    ]);
    setOpen(false);
  };

  return (
    <div className="menu-wrap" ref={ref}>
      <button aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        Export CSV <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="menu menu-right" role="menu">
          <button role="menuitem" className="menu-item" onClick={exportDaily}>
            <strong>Daily totals</strong>
            <span>One row per day: scans, couldn&apos;t read, drafts, active users</span>
          </button>
          <button role="menuitem" className="menu-item" onClick={exportUsers}>
            <strong>User activity</strong>
            <span>One row per user: last active, scans in this period, total</span>
          </button>
        </div>
      )}
    </div>
  );
}

/** A 16px bold tick (an icon, so every menu row keeps the same height). */
function Check({ on }: { on: boolean }) {
  return (
    <svg className="tick" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      {on && <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

/** Date range menu: presets as rows (the chosen one ticked), custom range at the bottom. */
function DateFilter({ range, earliest, onChange }: { range: Range; earliest: string; onChange: (r: { key: string; from?: string; to?: string }) => void }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [problem, setProblem] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const today = ymd(new Date());

  useEffect(() => {
    if (!open) return;
    setFrom(range.from);
    setTo(range.to);
    setProblem(null);
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, range.from, range.to]);

  const applyCustom = () => {
    if (!from || !to) return setProblem("Pick both dates.");
    if (from > to) return setProblem("The start date is after the end date.");
    if (to > today) return setProblem("The end date can't be in the future.");
    if (from < earliest) return setProblem(`Counts go back to ${longDay(earliest)}.`);
    onChange({ key: "custom", from, to });
    setOpen(false);
  };

  return (
    <div className="datefilter" ref={ref}>
      <button className="datefilter-btn" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path
            fill="currentColor"
            d="M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 16H5V10h14v10zm0-12H5V6h14v2z"
          />
        </svg>
        {range.label}
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="datefilter-menu" role="menu">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              role="menuitemradio"
              aria-checked={range.key === p.key}
              className={range.key === p.key ? "preset on" : "preset"}
              onClick={() => {
                onChange({ key: p.key });
                setOpen(false);
              }}
            >
              <Check on={range.key === p.key} />
              {p.label}
            </button>
          ))}
          <div className="custom">
            <div className="custom-title">
              <Check on={range.key === "custom"} />
              Custom range
            </div>
            <div className="custom-row">
              <label>
                From
                <input type="date" value={from} min={earliest} max={today} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label>
                To
                <input type="date" value={to} min={earliest} max={today} onChange={(e) => setTo(e.target.value)} />
              </label>
            </div>
            {problem && <p className="error small-error">{problem}</p>}
            <button className="primary apply" onClick={applyCustom}>
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{fmt(value)}</div>
      {sub && <div className="tile-sub">{sub}</div>}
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

const longDay = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

const shortDay = (date: string) => {
  const d = new Date(`${date}T00:00:00`);
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};

/** Scans per day for the chosen range: one series, bars from a single baseline, hover tooltip, table view. */
function ScansChart({ days, subtitle, today }: { days: Day[]; subtitle: string; today: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  // Draw at the real width so text stays 11px on a phone instead of being scaled down.
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(680);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [asTable]);

  const H = W < 480 ? 200 : 230;
  const pad = { top: 22, right: 8, bottom: 28, left: 36 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const max = Math.max(0, ...days.map((d) => d.scans));
  const { top, step } = niceMax(max);
  const band = plotW / days.length;
  // Bars: at most 24px, with at least a 2px gap between neighbours (90 days still fits).
  const barW = Math.max(1, Math.min(24, band - Math.max(2, band * 0.3)));
  const y = (v: number) => pad.top + plotH - (v / top) * plotH;
  const peak = max > 0 ? days.findIndex((d) => d.scans === max) : -1;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const hovered = hover === null ? null : days[hover];
  // Date labels at least ~56px apart, counted back from the last day so it is always labelled.
  const every = Math.max(1, Math.ceil(56 / band));
  const dayLabel = (date: string) => (date === today ? "Today" : shortDay(date));

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>Scans per day</h2>
          <p className="muted">{subtitle}</p>
        </div>
        <button className="link" onClick={() => setAsTable((v) => !v)}>
          {asTable ? "Show chart" : "Show as table"}
        </button>
      </div>

      {asTable ? (
        <table className="compact">
          <thead>
            <tr>
              <th>Day</th>
              <th className="num">Scans</th>
              <th className="num">Couldn&apos;t read</th>
              <th className="num">Drafts</th>
              <th className="num">Active users</th>
            </tr>
          </thead>
          <tbody>
            {[...days].reverse().map((d) => (
              <tr key={d.date}>
                <td>{shortDay(d.date)}</td>
                <td className="num">{d.scans}</td>
                <td className="num">{d.scanErrors}</td>
                <td className="num">{d.drafts}</td>
                <td className="num">{d.active}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="chart" ref={box} onMouseLeave={() => setHover(null)}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Scans per day, ${subtitle}. Highest: ${max}.`}>
            {ticks.map((v) => (
              <g key={v}>
                <line x1={pad.left} x2={W - pad.right} y1={y(v)} y2={y(v)} className="grid" />
                <text x={pad.left - 8} y={y(v)} dy="0.32em" textAnchor="end" className="axis">
                  {v}
                </text>
              </g>
            ))}
            {days.map((d, i) => {
              const cx = pad.left + band * i + band / 2;
              const h = (d.scans / top) * plotH;
              const x = cx - barW / 2;
              const yTop = pad.top + plotH - h;
              const r = Math.min(4, h, barW / 2);
              return (
                <g key={d.date}>
                  {h > 0 && (
                    <path
                      className={hover === i ? "bar on" : "bar"}
                      d={`M${x},${pad.top + plotH} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + barW - r} Q${x + barW},${yTop} ${x + barW},${yTop + r} V${pad.top + plotH} Z`}
                    />
                  )}
                  {i === peak && (
                    <text x={cx} y={yTop - 6} textAnchor="middle" className="value">
                      {d.scans}
                    </text>
                  )}
                  {((days.length - 1 - i) % every === 0 && (days.length - 1 - i >= every || i === days.length - 1)) && (
                    <text x={cx} y={H - 8} textAnchor={cx + 24 > W ? "end" : "middle"} className="axis">
                      {dayLabel(d.date)}
                    </text>
                  )}
                  {/* Hit target: the whole column, bigger than the bar. */}
                  <rect
                    x={pad.left + band * i}
                    y={pad.top}
                    width={band}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    tabIndex={0}
                    aria-label={`${shortDay(d.date)}: ${d.scans} scans`}
                  />
                </g>
              );
            })}
            <line x1={pad.left} x2={W - pad.right} y1={pad.top + plotH} y2={pad.top + plotH} className="baseline" />
          </svg>
          {hovered && hover !== null && (
            <div
              className="tooltip"
              style={{
                left: `${((pad.left + band * hover + band / 2) / W) * 100}%`,
                top: `${(y(hovered.scans) / H) * 100}%`,
              }}
            >
              <strong>{dayLabel(hovered.date)}</strong>
              <div>
                <span className="key" /> {hovered.scans} {hovered.scans === 1 ? "scan" : "scans"}
              </div>
              {hovered.scanErrors > 0 && <div className="muted-line">{hovered.scanErrors} couldn&apos;t be read</div>}
              <div className="muted-line">
                {hovered.drafts} {hovered.drafts === 1 ? "draft" : "drafts"} · {hovered.active} active{" "}
                {hovered.active === 1 ? "user" : "users"}
              </div>
            </div>
          )}
          {max === 0 && <p className="chart-empty">No scans in this period.</p>}
        </div>
      )}
    </div>
  );
}
