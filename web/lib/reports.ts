/**
 * Reports (admin → Reports): the app's numbers for a date range, bucketed by day, week or month, with the same
 * totals for the period just before it (same length) to compare against.
 *
 * Every date is the server's local calendar date, the same as the usage counts (lib/stats.ts). Usage counts (scans,
 * drafts, active users) are kept for 120 days; everything else (sign-ups, cards, payments, AI calls, emails) for good.
 */
import type { Db } from "./db";
import { dayKey } from "./stats";

export type Group = "day" | "week" | "month";

export const METRICS = [
  "newUsers",
  "activeUsers",
  "scans",
  "cardsSaved",
  "revenue",
  "purchases",
  "gst",
  "aiCost",
  "emailsSent",
  "emailsFailed",
] as const;
export type Metric = (typeof METRICS)[number];
export type Totals = Record<Metric, number>;

export type Bucket = Totals & { key: string; from: string; to: string };

export type Report = {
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

const DAY = 86400_000;
/** Usage counts (usage_days) go back this far. */
export const USAGE_KEEP_DAYS = 120;
/** The longest range a report covers. */
export const MAX_DAYS = 366;

const empty = (): Totals => Object.fromEntries(METRICS.map((m) => [m, 0])) as Totals;

/** "YYYY-MM-DD" n days after (or before) a date. */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T12:00:00`).getTime() - new Date(`${from}T12:00:00`).getTime()) / DAY) + 1;
}

/** By day up to a month, by week up to four months, by month beyond. */
export function autoGroup(days: number): Group {
  return days <= 31 ? "day" : days <= 120 ? "week" : "month";
}

/** The bucket a date falls in: the date itself, the Monday of its week, or the first of its month. */
function bucketStart(date: string, group: Group): string {
  if (group === "day") return date;
  if (group === "month") return `${date.slice(0, 7)}-01`;
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return dayKey(d);
}

/**
 * The server's UTC offset ("+05:30"), so SQL turns timestamps into the same calendar dates as the usage counts.
 * An offset rather than a zone name: PostgreSQL doesn't know every name Node reports (e.g. "Asia/Calcutta").
 * Taken once per report, so a daylight-saving change in the range can move a few late-night items by a day.
 */
function utcOffset(d = new Date()): string {
  const m = -d.getTimezoneOffset();
  const a = Math.abs(m);
  return `${m < 0 ? "-" : "+"}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}

type DayRow = { d: string; n: number; x?: number };

export class ReportStore {
  constructor(
    private readonly db: Db,
    private readonly usdToInr: number,
  ) {}

  /** With username: only that user's numbers (their sign-up, scans, cards, payments, AI cost and emails). */
  async report(from: string, to: string, group: Group, username?: string): Promise<Report> {
    const user = username ?? null;
    /** "Only this user's rows" for the user's parameter n (no-op without a user). */
    const mine = (col: string, n: number) => `($${n}::text is null or ${col} = $${n})`;
    const mineId = (col: string, n: number) => `($${n}::text is null or ${col} = (select id from users where username = $${n}))`;
    const days = daysBetween(from, to);
    const prevTo = addDays(from, -1);
    const prevFrom = addDays(from, -days);
    const usageFrom = dayKey(new Date(Date.now() - (USAGE_KEEP_DAYS - 1) * DAY));

    // Timestamps between the start of `a` and the end of `b`, as local calendar dates.
    const span = (col: string, a: number, b: number) =>
      `${col} >= ($${a}::date::timestamp at time zone $1::interval) and ${col} < (($${b}::date + 1)::timestamp at time zone $1::interval)`;
    const day = (col: string) => `to_char((${col} at time zone $1::interval)::date, 'YYYY-MM-DD')`;
    const TZ = utcOffset();
    const p = [TZ, prevFrom, to, user];

    const [signups, usage, cards, paid, ai, mail] = await Promise.all([
      this.db.query<DayRow>(`select ${day("created")} as d, count(*)::int as n from users where not admin and ${span("created", 2, 3)} and ${mine("username", 4)} group by 1`, p),
      this.db.query<{ username: string; d: string; scans: number; scan_errors: number; drafts: number; requests: number }>(
        `select u.username, to_char(d.day, 'YYYY-MM-DD') as d, d.scans, d.scan_errors, d.drafts, d.requests
           from usage_days d join users u on u.username = d.username and not u.admin
          where d.day between $1::date and $2::date and ${mine("u.username", 3)}`,
        [prevFrom, to, user],
      ),
      this.db.query<DayRow>(`select ${day("saved_at")} as d, count(*)::int as n from cards where ${span("saved_at", 2, 3)} and ${mineId("user_id", 4)} group by 1`, p),
      this.db.query<DayRow & { gst: number }>(
        `select ${day("paid_at")} as d, count(*)::int as n, coalesce(sum(total), 0)::bigint as x, coalesce(sum(gst), 0)::bigint as gst
           from payments where status = 'paid' and ${span("paid_at", 2, 3)} and ${mine("username", 4)} group by 1`,
        p,
      ),
      this.db.query<DayRow>(`select ${day("at")} as d, coalesce(sum(cost_usd), 0)::float8 as x from ai_usage where ${span("at", 2, 3)} and ${mine("username", 4)} group by 1`, p),
      this.db.query<DayRow & { status: string }>(
        `select ${day("sent_at")} as d, status, count(*)::int as n from mail_logs where ${span("sent_at", 2, 3)} and ${mine("username", 4)} group by 1, 2`,
        p,
      ),
    ]);

    // Per day, every metric except active users (distinct people, counted per bucket below).
    const perDay = new Map<string, Totals>();
    const at = (d: string) => {
      let t = perDay.get(d);
      if (!t) perDay.set(d, (t = empty()));
      return t;
    };
    for (const r of signups) at(r.d).newUsers += r.n;
    for (const r of usage) at(r.d).scans += r.scans;
    for (const r of cards) at(r.d).cardsSaved += r.n;
    for (const r of paid) {
      const t = at(r.d);
      t.purchases += r.n;
      t.revenue += Number(r.x);
      t.gst += Number(r.gst);
    }
    for (const r of ai) at(r.d).aiCost += Number(r.x) * this.usdToInr;
    for (const r of mail) at(r.d)[r.status === "sent" ? "emailsSent" : "emailsFailed"] += r.n;

    const sumUp = (a: string, b: string, keyOf?: (d: string) => string) => {
      const groups = new Map<string, { totals: Totals; people: Set<string> }>();
      const get = (k: string) => {
        let g = groups.get(k);
        if (!g) groups.set(k, (g = { totals: empty(), people: new Set() }));
        return g;
      };
      for (const [d, t] of perDay) {
        if (d < a || d > b) continue;
        const g = get(keyOf ? keyOf(d) : "all");
        for (const m of METRICS) g.totals[m] += t[m];
      }
      for (const r of usage) {
        if (r.d < a || r.d > b || r.requests <= 0) continue;
        get(keyOf ? keyOf(r.d) : "all").people.add(r.username);
      }
      for (const g of groups.values()) g.totals.activeUsers = g.people.size;
      return groups;
    };

    const round = (t: Totals): Totals => ({ ...t, aiCost: Math.round(t.aiCost * 100) / 100 });
    const totals = round(sumUp(from, to).get("all")?.totals ?? empty());
    const previousTotals = round(sumUp(prevFrom, prevTo).get("all")?.totals ?? empty());

    // Every bucket in the range, empty ones included, each clipped to the range (a week may start before `from`).
    const grouped = sumUp(from, to, (d) => bucketStart(d, group));
    const buckets: Bucket[] = [];
    for (let d = from; d <= to; ) {
      const key = bucketStart(d, group);
      const next = group === "day" ? addDays(key, 1) : group === "week" ? addDays(key, 7) : nextMonth(key);
      const end = addDays(next, -1) < to ? addDays(next, -1) : to;
      buckets.push({ key, from: d, to: end, ...round(grouped.get(key)?.totals ?? empty()) });
      d = next;
    }

    const cur = [TZ, from, to, user];
    const [now, byPlan, topUsage, topCards, topPaid, topAi, funnel, signupKinds] = await Promise.all([
      this.db.query<{ app_users: number; on_plan: number }>(
        `select (select count(*)::int from users where not admin and removed_at is null and ${mine("username", 1)}) as app_users,
                (select count(*)::int from accounts a join users u on u.username = a.username and u.removed_at is null
                  where a.plan_id is not null and a.expires_at > now() and ${mine("u.username", 1)}) as on_plan`,
        [user],
      ),
      this.db.query<{ plan: string; n: number; total: number; gst: number }>(
        `select plan_name as plan, count(*)::int as n, sum(total)::bigint as total, sum(gst)::bigint as gst
           from payments where status = 'paid' and ${span("paid_at", 2, 3)} and ${mine("username", 4)} group by 1 order by 3 desc`,
        cur,
      ),
      this.db.query<{ username: string; name: string | null; removed: boolean; scans: number }>(
        `select u.username, u.name, u.removed_at is not null as removed, sum(d.scans)::int as scans
           from usage_days d join users u on u.username = d.username and not u.admin
          where d.day between $1::date and $2::date and ${mine("u.username", 3)}
          group by 1, 2, 3 having sum(d.scans) > 0 order by 4 desc, 1`,
        [from, to, user],
      ),
      this.db.query<{ username: string; n: number }>(
        `select u.username, count(*)::int as n from cards c join users u on u.id = c.user_id
          where ${span("c.saved_at", 2, 3)} and ${mine("u.username", 4)} group by 1`,
        cur,
      ),
      this.db.query<{ username: string; x: number }>(
        `select username, sum(total)::bigint as x from payments where status = 'paid' and ${span("paid_at", 2, 3)} and ${mine("username", 4)} group by 1`,
        cur,
      ),
      this.db.query<{ username: string; x: number }>(
        `select username, sum(cost_usd)::float8 as x from ai_usage where username is not null and ${span("at", 2, 3)} and ${mine("username", 4)} group by 1`,
        cur,
      ),
      // People who signed up in the range: how many went on to scan, save a card and pay (at any time since).
      this.db.query<{ signed_up: number; scanned: number; saved: number; paid: number }>(
        `select count(*)::int as signed_up,
                count(*) filter (where coalesce(s.total_scans, 0) > 0)::int as scanned,
                count(*) filter (where exists (select 1 from cards c where c.user_id = u.id and c.saved_at is not null))::int as saved,
                count(*) filter (where exists (select 1 from payments p where p.user_id = u.id and p.status = 'paid'))::int as paid
           from users u left join usage_users s on s.username = u.username
          where not u.admin and ${span("u.created", 2, 3)} and ${mine("u.username", 4)}`,
        cur,
      ),
      this.db.query<{ google: number; password: number }>(
        `select count(*) filter (where google_sub is not null)::int as google, count(*) filter (where google_sub is null)::int as password
           from users where not admin and ${span("created", 2, 3)} and ${mine("username", 4)}`,
        cur,
      ),
    ]);

    const toMap = <T extends { username: string }>(rows: T[], f: (r: T) => number) => new Map(rows.map((r) => [r.username, f(r)]));
    const cardsOf = toMap(topCards, (r) => r.n);
    const paidOf = toMap(topPaid, (r) => Number(r.x));
    const aiOf = toMap(topAi, (r) => Number(r.x) * this.usdToInr);
    const errors = (a: string, b: string) => usage.reduce((n, r) => n + (r.d >= a && r.d <= b ? r.scan_errors : 0), 0);

    return {
      range: { from, to, days, group, usageFrom },
      previous: { from: prevFrom, to: prevTo },
      totals,
      previousTotals,
      buckets,
      now: { appUsers: now[0]?.app_users ?? 0, onPlan: now[0]?.on_plan ?? 0 },
      revenueByPlan: byPlan.map((r) => ({ plan: r.plan, purchases: r.n, revenue: Number(r.total), gst: Number(r.gst) })),
      topUsers: topUsage.map((r) => ({
        username: r.username,
        name: r.name,
        removed: r.removed,
        scans: r.scans,
        cardsSaved: cardsOf.get(r.username) ?? 0,
        revenue: paidOf.get(r.username) ?? 0,
        aiCost: Math.round((aiOf.get(r.username) ?? 0) * 100) / 100,
      })),
      funnel: {
        signedUp: funnel[0]?.signed_up ?? 0,
        scanned: funnel[0]?.scanned ?? 0,
        saved: funnel[0]?.saved ?? 0,
        paid: funnel[0]?.paid ?? 0,
      },
      signups: { google: signupKinds[0]?.google ?? 0, password: signupKinds[0]?.password ?? 0 },
      scanErrors: { current: errors(from, to), previous: errors(prevFrom, prevTo) },
    };
  }
}

function nextMonth(first: string): string {
  const [y, m] = first.split("-").map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}
