/**
 * Usage counts for the admin dashboard: per user, per day, how many scans/drafts/logins and when they were
 * last active. Counts only: no card contents, names from cards or photos (those stay in each user's own
 * Google Sheet). Kept in stats.json (git-ignored), 120 days of history.
 */
import fs from "node:fs";
import path from "node:path";

export type DayCounts = { scans: number; scanErrors: number; drafts: number; logins: number; requests: number };
export type UserStats = {
  lastSeen?: string;
  lastLogin?: string;
  lastScan?: string;
  totalScans: number;
  days: Record<string, DayCounts>;
};
type StatsFile = { since: string; users: Record<string, UserStats> };

export type Event = "seen" | "login" | "scan" | "scanError" | "draft";

const KEEP_DAYS = 120;
const emptyDay = (): DayCounts => ({ scans: 0, scanErrors: 0, drafts: 0, logins: 0, requests: 0 });

/** Local calendar date, e.g. "2026-12-01" (the server's time zone). */
export function dayKey(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export class StatsStore {
  private data: StatsFile | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly file: string) {}

  private load(): StatsFile {
    if (this.data) return this.data;
    try {
      const d = JSON.parse(fs.readFileSync(this.file, "utf8")) as StatsFile;
      this.data = { since: d.since ?? new Date().toISOString(), users: d.users ?? {} };
    } catch {
      this.data = { since: new Date().toISOString(), users: {} };
    }
    return this.data;
  }

  /** Writes at most every 2 seconds, atomically (temp file + rename). */
  private scheduleSave() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, 2000);
    this.timer.unref?.();
  }

  flush() {
    if (!this.data) return;
    try {
      const tmp = `${this.file}.tmp`;
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify(this.data) + "\n", { mode: 0o600 });
      fs.renameSync(tmp, this.file);
    } catch (e) {
      // A read-only disk (Cloud Run) must never break the app: the dashboard just shows this run's counts.
      console.warn(`Couldn't save usage stats: ${(e as Error).message}`);
    }
  }

  record(username: string, event: Event, now = new Date()) {
    const data = this.load();
    const u = (data.users[username] ??= { totalScans: 0, days: {} });
    const key = dayKey(now);
    const day = (u.days[key] ??= emptyDay());
    const iso = now.toISOString();
    day.requests++;
    u.lastSeen = iso;
    if (event === "login") {
      day.logins++;
      u.lastLogin = iso;
    } else if (event === "scan") {
      day.scans++;
      u.totalScans++;
      u.lastScan = iso;
    } else if (event === "scanError") {
      day.scanErrors++;
    } else if (event === "draft") {
      day.drafts++;
    }
    // Drop days older than KEEP_DAYS.
    const cutoff = dayKey(new Date(now.getTime() - KEEP_DAYS * 86400_000));
    for (const k of Object.keys(u.days)) if (k < cutoff) delete u.days[k];
    this.scheduleSave();
  }

  /** A removed user's counts go too. */
  forget(username: string) {
    const data = this.load();
    if (data.users[username]) {
      delete data.users[username];
      this.scheduleSave();
    }
  }

  snapshot(): StatsFile {
    return structuredClone(this.load());
  }
}
