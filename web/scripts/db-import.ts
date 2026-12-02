/**
 * npm run db:import: copies the old JSON files (users.json, billing.json, stats.json in web/) into PostgreSQL.
 * One transaction: everything is imported or nothing is. Safe to run again: rows already in the database
 * are left as they are (never overwritten). The JSON files aren't changed; move them away once you've checked.
 */
import fs from "node:fs";
import path from "node:path";
import type { Account, Payment, Plan, Settings } from "../lib/billing";
import { config } from "../lib/config";
import { postgres } from "../lib/db";
import type { UserStats } from "../lib/stats";
import type { UserRecord } from "../lib/users";

const file = (env: string, name: string) => path.resolve(process.cwd(), process.env[env] ?? name);
function readJson<T>(p: string): T | null {
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, "utf8")) as T;
}

const users = readJson<{ users: UserRecord[] }>(file("USERS_FILE", "users.json"))?.users ?? [];
const billing = readJson<{ settings?: Partial<Settings>; plans?: Plan[]; accounts?: Record<string, Account>; payments?: Payment[] }>(
  file("BILLING_FILE", "billing.json"),
);
const stats = readJson<{ since?: string; users?: Record<string, UserStats> }>(file("STATS_FILE", "stats.json"));

const db = postgres(config.databaseUrl);
const added = { users: 0, plans: 0, accounts: 0, payments: 0, usageUsers: 0, usageDays: 0 };
const n = (rows: unknown[]) => rows.length;

try {
  await db.tx(async (q) => {
    for (const u of users) {
      added.users += n(
        await q.query(
          `insert into users (username, name, email, phone, admin, salt, hash, created, password_changed)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict (username) do nothing returning username`,
          [u.username, u.name ?? null, u.email ?? null, u.phone ?? null, !!u.admin, u.salt, u.hash, u.created, u.passwordChanged ?? null],
        ),
      );
    }

    if (billing?.settings)
      await q.query("insert into settings (key, value) values ('billing', $1::jsonb) on conflict (key) do nothing", [JSON.stringify(billing.settings)]);
    for (const p of billing?.plans ?? []) {
      added.plans += n(
        await q.query(
          `insert into plans (id, name, description, price, gst_percent, duration_days, scan_limit, features, active, created, updated)
           values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11) on conflict (id) do nothing returning id`,
          [p.id, p.name, p.description ?? null, p.price, p.gstPercent, p.durationDays, p.scanLimit, JSON.stringify(p.features ?? []), p.active, p.created, p.updated],
        ),
      );
    }
    for (const [username, a] of Object.entries(billing?.accounts ?? {})) {
      const s = a.subscription;
      added.accounts += n(
        await q.query(
          `insert into accounts (username, free_used, plan_id, plan_name, started_at, expires_at, scan_limit, scans_used, source)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict (username) do nothing returning username`,
          [username, a.freeUsed ?? 0, s?.planId ?? null, s?.planName ?? null, s?.startedAt ?? null, s?.expiresAt ?? null, s?.scanLimit ?? null, s?.scansUsed ?? 0, s?.source ?? null],
        ),
      );
    }
    for (const p of billing?.payments ?? []) {
      added.payments += n(
        await q.query(
          `insert into payments (id, username, plan_id, plan_name, amount, gst, total, status, provider, link_id, link_url,
             provider_payment_id, created, paid_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) on conflict (id) do nothing returning id`,
          [p.id, p.username, p.planId, p.planName, p.amount, p.gst, p.total, p.status, p.provider, p.linkId ?? null, p.linkUrl ?? null,
            p.providerPaymentId ?? null, p.created, p.paidAt ?? null],
        ),
      );
    }

    // The dashboard's "counting since" date: keep the earlier one.
    if (stats?.since)
      await q.query(
        `update settings set value = to_jsonb($1::timestamptz)
         where key = 'stats_since' and (value #>> '{}')::timestamptz > $1::timestamptz`,
        [stats.since],
      );
    for (const [username, s] of Object.entries(stats?.users ?? {})) {
      added.usageUsers += n(
        await q.query(
          `insert into usage_users (username, last_seen, last_login, last_scan, total_scans)
           values ($1, $2, $3, $4, $5) on conflict (username) do nothing returning username`,
          [username, s.lastSeen ?? null, s.lastLogin ?? null, s.lastScan ?? null, s.totalScans ?? 0],
        ),
      );
      for (const [day, d] of Object.entries(s.days ?? {})) {
        added.usageDays += n(
          await q.query(
            `insert into usage_days (username, day, scans, scan_errors, drafts, logins, requests)
             values ($1, $2::date, $3, $4, $5, $6, $7) on conflict (username, day) do nothing returning username`,
            [username, day, d.scans ?? 0, d.scanErrors ?? 0, d.drafts ?? 0, d.logins ?? 0, d.requests ?? 0],
          ),
        );
      }
    }
  });
  console.log("✓ Imported into PostgreSQL (rows already there were kept):");
  console.log(`  users ${added.users}/${users.length}, plans ${added.plans}/${billing?.plans?.length ?? 0}, ` +
    `accounts ${added.accounts}/${Object.keys(billing?.accounts ?? {}).length}, payments ${added.payments}/${billing?.payments?.length ?? 0}, ` +
    `usage: ${added.usageUsers} users, ${added.usageDays} days`);
  console.log("  The JSON files weren't changed. Once the admin panel looks right, move them out of web/ (keep a copy as a backup).");
} catch (e) {
  console.error(`✗ Nothing was imported: ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await db.end();
}
