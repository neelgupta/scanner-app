"use client";

/** Dashboard: how the app is being used (counts only; card details stay in each user's Google Sheet). */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Expired, api, fmtDate, timeAgo, useAdmin } from "./client";

type Day = { date: string; scans: number; scanErrors: number; drafts: number; active: number };
type UserRow = {
  username: string;
  name: string | null;
  created: string;
  lastSeen: string | null;
  lastLogin: string | null;
  lastScan: string | null;
  scansWeek: number;
  scansTotal: number;
};
type Stats = {
  since: string;
  totals: {
    appUsers: number;
    activeToday: number;
    activeWeek: number;
    scansToday: number;
    scansWeek: number;
    scanErrorsWeek: number;
    draftsWeek: number;
  };
  days: Day[];
  users: UserRow[];
  server: { reader: string; readerOk: boolean; publicUrl: string | null; scansPerHour: number; appBuilt: string | null };
};

const fmt = (n: number) => n.toLocaleString();

export default function DashboardView() {
  const { onExpired } = useAdmin();
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setStats(await api<Stats>("GET", "/admin/api/stats"));
    } catch (e) {
      if (e instanceof Expired) onExpired(e.message);
      else setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onExpired]);

  useEffect(() => {
    load();
  }, [load]);

  if (!stats) return <section>{error ? <p className="error">{error}</p> : <p className="center">Loading…</p>}</section>;

  const t = stats.totals;
  const users = [...stats.users].sort((a, b) => (b.lastSeen ?? "").localeCompare(a.lastSeen ?? ""));

  return (
    <section>
      <div className="head">
        <div>
          <h1>Dashboard</h1>
          <p className="muted">How the app is being used. Counted since {fmtDate(stats.since)}.</p>
        </div>
        <button onClick={load} disabled={loading}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {error && <p className="error">{error}</p>}

      <div className="tiles">
        <Tile label="App users" value={t.appUsers} />
        <Tile label="Active today" value={t.activeToday} />
        <Tile label="Active, last 7 days" value={t.activeWeek} sub={t.appUsers ? `of ${fmt(t.appUsers)} users` : undefined} />
        <Tile label="Scans today" value={t.scansToday} />
        <Tile
          label="Scans, last 7 days"
          value={t.scansWeek}
          sub={t.scanErrorsWeek ? `${fmt(t.scanErrorsWeek)} couldn't be read` : "All read successfully"}
        />
        <Tile label="AI drafts, last 7 days" value={t.draftsWeek} />
      </div>

      <ScansChart days={stats.days} />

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
                <th className="num">Scans, 7 days</th>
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
                  <td className="num">{fmt(u.scansWeek)}</td>
                  <td className="num">{fmt(u.scansTotal)}</td>
                  <td>{timeAgo(u.lastScan)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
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
      </div>
      <p className="muted small">Only counts are kept. Card details and photos stay in each user&apos;s own Google Sheet and Drive.</p>
    </section>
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

/** Scans per day, last 14 days: one series, bars from a single baseline, hover tooltip, table view. */
function ScansChart({ days }: { days: Day[] }) {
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
  const barW = Math.min(24, band - 8);
  const y = (v: number) => pad.top + plotH - (v / top) * plotH;
  const peak = max > 0 ? days.findIndex((d) => d.scans === max) : -1;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const hovered = hover === null ? null : days[hover];
  // Date labels: every other day, or every 4th when bars are narrow; always "Today".
  const every = band < 34 ? 4 : 2;

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>Scans per day</h2>
          <p className="muted">Last 14 days, all users</p>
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
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Scans per day for the last 14 days. Highest: ${max}.`}>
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
              const r = Math.min(4, h);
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
                    <text x={cx} y={H - 8} textAnchor="middle" className="axis">
                      {i === days.length - 1 ? "Today" : shortDay(d.date)}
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
              <strong>{hover === days.length - 1 ? "Today" : shortDay(hovered.date)}</strong>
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
          {max === 0 && <p className="chart-empty">No scans in the last 14 days yet.</p>}
        </div>
      )}
    </div>
  );
}
