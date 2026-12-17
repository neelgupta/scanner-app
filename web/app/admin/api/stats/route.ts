import fs from "node:fs";
import { cardReader, config } from "@/lib/config";
import { deps, json, mineOnly, requirePanel, route } from "@/lib/http";
import { dayKey } from "@/lib/stats";

export const dynamic = "force-dynamic";

const DEFAULT_DAYS = 14;
const MAX_DAYS = 120; // counts are kept for 120 days
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Local calendar dates from..to inclusive ("YYYY-MM-DD"). */
function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T12:00:00`);
  while (dayKey(d) <= to && out.length <= MAX_DAYS) {
    out.push(dayKey(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

/**
 * Everything the dashboard shows for a date range (?from=YYYY-MM-DD&to=YYYY-MM-DD, default the last 14 days):
 * totals, one entry per day, per-user activity and server status. A non-admin gets only their own numbers.
 */
export const GET = route(async (req) => {
  const me = await requirePanel(req);
  const only = mineOnly(me);
  const [stats, allUsers] = await Promise.all([deps.stats.snapshot(), deps.users.list()]);
  // Removed users still count in the history (scans per day, activity), just not as current app users.
  const appUsers = allUsers.filter((u) => (only ? u.username === only.username : !u.admin));
  const activeAppUsers = appUsers.filter((u) => !u.removedAt);
  const now = new Date();
  const today = dayKey(now);
  const earliest = dayKey(new Date(now.getTime() - (MAX_DAYS - 1) * 86400_000));
  const q = new URL(req.url).searchParams;
  let to = q.get("to") ?? "";
  let from = q.get("from") ?? "";
  if (!DATE.test(to) || to > today) to = today;
  if (!DATE.test(from)) from = dayKey(new Date(new Date(`${to}T12:00:00`).getTime() - (DEFAULT_DAYS - 1) * 86400_000));
  if (from < earliest) from = earliest;
  if (from > to) from = to;
  const dates = datesBetween(from, to);
  const ai = await deps.aiUsage.total(from, to, only?.id);
  const inRange = new Set(dates);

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
    const scansInRange = Object.entries(s?.days ?? {}).reduce((n, [k, d]) => n + (inRange.has(k) ? d.scans : 0), 0);
    return {
      username: u.username,
      name: u.name ?? null,
      created: u.created,
      lastSeen: s?.lastSeen ?? null,
      lastLogin: s?.lastLogin ?? null,
      lastScan: s?.lastScan ?? null,
      scansInRange,
      scansTotal: s?.totalScans ?? 0,
    };
  });

  const activeIn = (keys: Set<string>) =>
    appUsers.filter((u) => Object.entries(stats.users[u.username]?.days ?? {}).some(([k, d]) => keys.has(k) && d.requests > 0)).length;
  const sum = (k: "scans" | "scanErrors" | "drafts") => days.reduce((n, d) => n + d[k], 0);
  const apk = fs.existsSync(deps.apkPath) ? fs.statSync(deps.apkPath).mtime.toISOString() : null;
  const reader = cardReader();

  return json({
    since: stats.since,
    range: { from, to, days: dates.length, earliest },
    totals: {
      appUsers: activeAppUsers.length,
      activeUsers: activeIn(inRange),
      scans: sum("scans"),
      scanErrors: sum("scanErrors"),
      drafts: sum("drafts"),
      busiestDay: days.reduce((best, d) => (d.scans > best.scans ? d : best), days[0]),
      // Estimated AI spend (see lib/aiUsage.ts), in rupees at USD_TO_INR.
      aiCost: { usd: ai.cost, calls: ai.calls, usdToInr: Number(process.env.USD_TO_INR) || 88 },
    },
    days,
    users,
    server: {
      reader:
        reader === "azure"
          ? `Azure Document Intelligence + OpenAI (${config.openai.model})`
          : reader === "openai"
            ? `OpenAI (${config.openai.model})`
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
