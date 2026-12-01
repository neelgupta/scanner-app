import fs from "node:fs";
import { cardReader, config } from "@/lib/config";
import { deps, json, requireAdmin, route } from "@/lib/http";
import { dayKey } from "@/lib/stats";

export const dynamic = "force-dynamic";

const DAYS = 14;

/** Everything the dashboard shows: totals, the last 14 days, per-user activity and server status. */
export const GET = route((req) => {
  requireAdmin(req);
  const stats = deps.stats.snapshot();
  const appUsers = deps.users.list().filter((u) => !u.admin);
  const now = new Date();
  const dates = Array.from({ length: DAYS }, (_, i) => dayKey(new Date(now.getTime() - (DAYS - 1 - i) * 86400_000)));
  const today = dates[DAYS - 1];
  const week = new Set(dates.slice(-7));

  const days = dates.map((date) => {
    let scans = 0;
    let scanErrors = 0;
    let drafts = 0;
    let active = 0;
    for (const u of appUsers) {
      const d = stats.users[u.username]?.days[date];
      if (!d) continue;
      scans += d.scans;
      scanErrors += d.scanErrors;
      drafts += d.drafts;
      if (d.requests > 0) active++;
    }
    return { date, scans, scanErrors, drafts, active };
  });

  const users = appUsers.map((u) => {
    const s = stats.users[u.username];
    const scansWeek = Object.entries(s?.days ?? {}).reduce((n, [k, d]) => n + (week.has(k) ? d.scans : 0), 0);
    return {
      username: u.username,
      name: u.name ?? null,
      created: u.created,
      lastSeen: s?.lastSeen ?? null,
      lastLogin: s?.lastLogin ?? null,
      lastScan: s?.lastScan ?? null,
      scansWeek,
      scansTotal: s?.totalScans ?? 0,
    };
  });

  const activeIn = (keys: Set<string>) =>
    appUsers.filter((u) => Object.entries(stats.users[u.username]?.days ?? {}).some(([k, d]) => keys.has(k) && d.requests > 0)).length;
  const lastWeek = days.slice(-7);
  const apk = fs.existsSync(deps.apkPath) ? fs.statSync(deps.apkPath).mtime.toISOString() : null;
  const reader = cardReader();

  return json({
    since: stats.since,
    totals: {
      appUsers: appUsers.length,
      activeToday: activeIn(new Set([today])),
      activeWeek: activeIn(week),
      scansToday: days[DAYS - 1].scans,
      scansWeek: lastWeek.reduce((n, d) => n + d.scans, 0),
      scanErrorsWeek: lastWeek.reduce((n, d) => n + d.scanErrors, 0),
      draftsWeek: lastWeek.reduce((n, d) => n + d.drafts, 0),
    },
    days,
    users,
    server: {
      reader:
        reader === "azure"
          ? "Azure (Document Intelligence + OpenAI)"
          : reader === "gemini"
            ? `Google Gemini (${config.geminiModels[0]})`
            : "Not set up",
      readerOk: reader !== "none",
      publicUrl: process.env.PUBLIC_URL?.replace(/\/+$/, "") || null,
      scansPerHour: deps.scansPerHour,
      appBuilt: apk,
    },
  });
});
