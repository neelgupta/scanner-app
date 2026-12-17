"use client";

/** Dashboard: how the app is being used (counts only; card details stay in each user's Google Sheet). */
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Expired, api, fmtDate, timeAgo, useAdmin, can, seesAll } from "./client";
import { csvTime, downloadCsv } from "./csv";
import { DEFAULT_RANGE, DateFilter, longDay, rangeFromParams, ymd } from "./DateRange";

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
    aiCost: { usd: number; calls: number; usdToInr: number };
  };
  days: Day[];
  users: UserRow[];
  server: { reader: string; readerOk: boolean; publicUrl: string | null; scansPerHour: number; appBuilt: string | null };
};

const fmt = (n: number) => n.toLocaleString();

export default function DashboardView() {
  const { me, onExpired } = useAdmin();
  const all = seesAll(me, "dashboard");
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
          {all && (
            <>
              <Tile label="App users" value={t.appUsers} sub="All accounts" />
              <Tile label="Active users" value={t.activeUsers} sub={t.appUsers ? `of ${fmt(t.appUsers)} used the app` : undefined} />
            </>
          )}
          <Tile label="Scans" value={t.scans} sub={`${perDay < 10 ? perDay.toFixed(1) : Math.round(perDay)} per day on average`} />
          <Tile label="Couldn't be read" value={t.scanErrors} sub={t.scans + t.scanErrors ? `${Math.round((t.scanErrors / (t.scans + t.scanErrors)) * 100)}% of attempts` : undefined} />
          <Tile label="AI drafts" value={t.drafts} sub="Follow-up messages" />
          <Tile
            label="Busiest day"
            value={t.busiestDay?.scans ?? 0}
            sub={t.busiestDay && t.busiestDay.scans > 0 ? `scans on ${longDay(t.busiestDay.date)}` : "No scans yet"}
          />
          <Link href={params.toString() ? `/admin/ai?${params.toString()}` : "/admin/ai"} className="tile tile-link">
            <div className="tile-label">AI cost</div>
            <div className="tile-value">
              ₹{(t.aiCost.usd * t.aiCost.usdToInr).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="tile-sub">
              {fmt(t.aiCost.calls)} AI calls · ${t.aiCost.usd.toFixed(2)} · details →
            </div>
          </Link>
        </div>

        <ScansChart days={stats.days} subtitle={`${range.label}, ${all ? "all users" : "your scans"}`} today={ymd(new Date())} />

        <div className="card list">
          <div className="card-head">
            <h2>{all ? "User activity" : "Your activity"}</h2>
            {can(me, "users") && (
              <Link href="/admin/users" className="small-link">
                Manage users →
              </Link>
            )}
          </div>
          {users.length === 0 ? (
            <p className="muted pad">{all ? "No app users yet. Add one on the Users page." : "No activity yet."}</p>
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
    downloadCsv(`nokard-daily-${suffix}.csv`, [
      ["Date", "Scans", "Couldn't be read", "AI drafts", "Active users"],
      ...stats.days.map((d) => [d.date, d.scans, d.scanErrors, d.drafts, d.active]),
      ["Total", stats.totals.scans, stats.totals.scanErrors, stats.totals.drafts, stats.totals.activeUsers],
    ]);
    setOpen(false);
  };

  const exportUsers = () => {
    const users = [...stats.users].sort((a, b) => a.username.localeCompare(b.username));
    downloadCsv(`nokard-users-${suffix}.csv`, [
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
      <button className="btn-icon" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        Export CSV <svg className="chev-down" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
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
