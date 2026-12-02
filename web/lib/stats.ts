/**
 * Usage counts for the admin dashboard: per user, per day, how many scans/drafts/logins and when they were
 * last active. Counts only: no card contents, names from cards or photos (those stay in each user's own
 * Google Sheet). Stored in PostgreSQL (usage_users, usage_days), 120 days of history.
 */
import { type Db, iso, isoOrUndef } from "./db";

export type DayCounts = { scans: number; scanErrors: number; drafts: number; logins: number; requests: number };
export type UserStats = {
  lastSeen?: string;
  lastLogin?: string;
  lastScan?: string;
  totalScans: number;
  days: Record<string, DayCounts>;
};
export type StatsSnapshot = { since: string; users: Record<string, UserStats> };

export type Event = "seen" | "login" | "scan" | "scanError" | "draft";

const KEEP_DAYS = 120;

/** Local calendar date, e.g. "2026-12-01" (the server's time zone). */
export function dayKey(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export class StatsStore {
  constructor(private readonly db: Db) {}

  /** Counts one request. Never fails the request it's counting: a problem is only logged. */
  async record(username: string, event: Event, now = new Date()) {
    const n = (e: Event) => (event === e ? 1 : 0);
    try {
      // One round trip: the user's last-seen times, then today's counts.
      await this.db.query(
        `with u as (
           insert into usage_users (username, last_seen, last_login, last_scan, total_scans)
           values ($1, $2::timestamptz, case when $3 = 1 then $2::timestamptz end, case when $4 = 1 then $2::timestamptz end, $4)
           on conflict (username) do update set
             last_seen = excluded.last_seen,
             last_login = coalesce(excluded.last_login, usage_users.last_login),
             last_scan = coalesce(excluded.last_scan, usage_users.last_scan),
             total_scans = usage_users.total_scans + excluded.total_scans
         )
         insert into usage_days (username, day, scans, scan_errors, drafts, logins, requests)
         values ($1, $5::date, $4, $6, $7, $3, 1)
         on conflict (username, day) do update set
           scans = usage_days.scans + excluded.scans,
           scan_errors = usage_days.scan_errors + excluded.scan_errors,
           drafts = usage_days.drafts + excluded.drafts,
           logins = usage_days.logins + excluded.logins,
           requests = usage_days.requests + 1`,
        [username, now.toISOString(), n("login"), n("scan"), dayKey(now), n("scanError"), n("draft")],
      );
    } catch (e) {
      console.warn(`Couldn't save usage stats: ${(e as Error).message}`);
    }
  }

  /** A removed user's counts go too. */
  async forget(username: string) {
    await this.db.query("delete from usage_days where username = $1", [username]);
    await this.db.query("delete from usage_users where username = $1", [username]);
  }

  /** Everything the dashboard needs. Also drops days older than 120 days. */
  async snapshot(now = new Date()): Promise<StatsSnapshot> {
    await this.db.query("delete from usage_days where day < $1::date", [dayKey(new Date(now.getTime() - KEEP_DAYS * 86400_000))]);
    const [since] = await this.db.query("select value #>> '{}' as since from settings where key = 'stats_since'");
    const users: Record<string, UserStats> = {};
    for (const r of await this.db.query("select * from usage_users")) {
      users[r.username] = {
        lastSeen: isoOrUndef(r.last_seen),
        lastLogin: isoOrUndef(r.last_login),
        lastScan: isoOrUndef(r.last_scan),
        totalScans: r.total_scans,
        days: {},
      };
    }
    const days = await this.db.query(
      "select username, to_char(day, 'YYYY-MM-DD') as day, scans, scan_errors, drafts, logins, requests from usage_days",
    );
    for (const d of days) {
      const u = (users[d.username] ??= { totalScans: 0, days: {} });
      u.days[d.day] = { scans: d.scans, scanErrors: d.scan_errors, drafts: d.drafts, logins: d.logins, requests: d.requests };
    }
    return { since: since?.since ? iso(new Date(since.since)) : now.toISOString(), users };
  }
}
