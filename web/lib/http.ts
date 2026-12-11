/**
 * Shared pieces for the API route handlers in app/: dependencies, errors, auth and rate limits.
 * Errors always come back as JSON { detail: "…" }, which is what the mobile app shows to the user.
 */
import { AiUsageStore, setAiUsageSink } from "./aiUsage";
import { BillingStore } from "./billing";
import { CardStore } from "./cards";
import { config } from "./config";
import { type Db, postgresPool, withMigrations } from "./db";
import { draftFollowUp } from "./draft";
import { planSearch } from "./search";
import { EmailStore, ensureEmailWorker } from "./email";
import { EventStore } from "./events";
import { MailAccountStore } from "./mailAccounts";
import { MailError, MailService, ensureMailWorker } from "./mailSend";
import { MailTemplateStore } from "./mailTemplates";
import { MailTriggers, rememberOrigin } from "./mailTriggers";
import { NetworkStore } from "./network";
import { ExtractionError, extractCard } from "./extract";
import { type PaymentProvider, razorpay } from "./razorpay";
import { SecretStore, applySecrets } from "./secrets";
import { type Permission, type Principal, canAny, canManage as canManagePerm, hasPanel, permissionsOf } from "./permissions";
import { RoleStore } from "./roles";
import { readSessionInfo } from "./session";
import { StatsStore } from "./stats";
import { type UserRecord, UserStore } from "./users";

/**
 * One connection pool per server (kept across Next.js dev reloads so they don't pile up). The migration check is
 * made fresh on each reload: kept with the pool, it would remember the old migrations list, and new code would query
 * columns that don't exist yet ("Something went wrong on the server") until a restart.
 */
const g = globalThis as { __cardScannerPool?: Db };
const db = withMigrations((g.__cardScannerPool ??= postgresPool(config.databaseUrl)));

/** System email (admin panel → Email): mailboxes, templates, routing and logs. */
const mailAccounts = new MailAccountStore(db);
const mail = new MailService(db, mailAccounts);
const mailTemplates = new MailTemplateStore(db);
const users = new UserStore(db);
const billing = new BillingStore(db);

/** What the routes use. Tests swap these for fakes. */
export const deps = {
  users,
  roles: new RoleStore(db),
  stats: new StatsStore(db),
  billing,
  cards: new CardStore(db),
  aiUsage: new AiUsageStore(db),
  secrets: new SecretStore(db),
  email: new EmailStore(db),
  events: new EventStore(db),
  network: new NetworkStore(db),
  mailAccounts,
  mail,
  mailTemplates,
  mailTriggers: new MailTriggers(db, mail, mailTemplates, users, billing),
  payments: razorpay(config.razorpay.keyId, config.razorpay.keySecret) as PaymentProvider,
  publicUrl: config.publicUrl,
  sessionSecret: config.sessionSecret,
  extract: extractCard as (front: Buffer, back?: Buffer) => ReturnType<typeof extractCard>,
  draft: draftFollowUp as typeof draftFollowUp,
  search: planSearch as typeof planSearch,
  scansPerHour: config.scansPerHour,
  apkPath: config.apkPath,
};

/** The Razorpay client made from the admin panel's keys (replaced when they change; tests may swap deps.payments). */
let ownPayments = deps.payments;

/**
 * Loads the API keys from the admin panel (Settings) into `config`, at most every 15 seconds per server
 * (right away after the admin saves them). Every route runs this first, so a change needs no restart.
 */
const keysState = globalThis as { __cardScannerKeysAt?: number };
export async function syncApiKeys(force = false): Promise<void> {
  if (!force && Date.now() - (keysState.__cardScannerKeysAt ?? 0) < 15_000) return;
  const { values } = await deps.secrets.load();
  keysState.__cardScannerKeysAt = Date.now();
  const razorpayChanged = applySecrets(values);
  if ((razorpayChanged || ownPayments.keyId !== config.razorpay.keyId) && deps.payments === ownPayments) {
    deps.payments = ownPayments = razorpay(config.razorpay.keyId, config.razorpay.keySecret);
  }
}

// Every AI call is written to the ai_usage table (through deps, so tests or a swap of the store still work).
setAiUsageSink((row) => deps.aiUsage.record(row));

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const json = (data: unknown, status = 200, headers?: HeadersInit) => Response.json(data, { status, headers });

/** Wraps a route handler so thrown errors become { detail } JSON responses. */
export function route<A extends unknown[]>(fn: (req: Request, ...rest: A) => Promise<Response> | Response) {
  return async (req: Request, ...rest: A): Promise<Response> => {
    try {
      await syncApiKeys().catch((e) => console.warn(`Couldn't load the API keys: ${(e as Error).message}`));
      // The template email sender: normally started with the server (instrumentation.ts); this covers a server
      // that was already running when it was added, or where that didn't run.
      ensureEmailWorker(deps.email, () => syncApiKeys());
      // System email: scheduled sends and the date-based automatic emails (see lib/mailSend.ts).
      ensureMailWorker(deps.mail, () => syncApiKeys(), () => deps.mailTriggers.checkDates());
      rememberOrigin(publicOrigin(req));
      return await fn(req, ...rest);
    } catch (e) {
      if (e instanceof HttpError || e instanceof ExtractionError || e instanceof MailError) return json({ detail: e.message }, e.status);
      console.error(e);
      return json({ detail: "Something went wrong on the server." }, 500);
    }
  };
}

/** Parses a JSON body (max 100 KB, or `maxBytes` for routes that take a photo). */
export async function readJson(req: Request, maxBytes = 100 * 1024): Promise<unknown> {
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, "Request is too large.");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "Invalid request.");
  }
}

/** Simple per-key sliding-window limiter (one server process is enough for this app). */
function rateLimiter(limit: () => number, windowMs: number) {
  const hits = new Map<string, number[]>();
  const allow = (key: string): boolean => {
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= limit()) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.set(key, recent);
    return true;
  };
  return Object.assign(allow, { reset: () => hits.clear() });
}

export const limits = {
  scan: rateLimiter(() => deps.scansPerHour, 60 * 60 * 1000),
  login: rateLimiter(() => 10, 15 * 60 * 1000), // per username: slows password guessing
  draft: rateLimiter(() => 120, 60 * 60 * 1000),
  search: rateLimiter(() => 200, 60 * 60 * 1000),
  register: rateLimiter(() => 5, 60 * 60 * 1000), // per address: slows fake sign-ups for free scans
  network: rateLimiter(() => 1500, 60 * 60 * 1000), // per user: My network map (reloads every 5 s, plus location updates)
  smtp: rateLimiter(() => 20, 60 * 60 * 1000), // per user: connecting an SMTP account (each try opens a connection)
};

export function resetLimits() {
  for (const l of Object.values(limits)) l.reset();
}

/** The logged-in user from "Authorization: Bearer <token>", or a 401. */
export async function requireUser(req: Request): Promise<UserRecord> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const session = token && deps.sessionSecret ? readSessionInfo(token, deps.sessionSecret) : null;
  const user = session ? await deps.users.find(session.username) : undefined;
  // A password reset signs out every login made before it.
  // A password reset signs out every login made before it; a login from before the account existed belongs to a
  // removed user who had the same username, so it never works for the new one.
  const stale =
    !!user &&
    !!session &&
    (session.issuedAt < Date.parse(user.created) - 1000 || (!!user.passwordChanged && session.issuedAt < Date.parse(user.passwordChanged)));
  if (!session || !user || stale) throw new HttpError(401, "Your login has expired or the account was removed. Please log in again.");
  if (!user.admin) await deps.stats.record(user.username, "seen");
  return user;
}

/** Only admins (made by `npm run seed`): for the few things no role can be given. */
export async function requireAdmin(req: Request): Promise<UserRecord> {
  const user = await requireUser(req);
  if (!user.admin) throw new HttpError(403, "Only admins can do this.");
  return user;
}

/**
 * The logged-in user if they have any of these permissions (admins have all of them), else a 403. See
 * lib/permissions.ts for the list; the user's role is read on every request, so a change applies at once.
 */
export async function requirePermission(req: Request, ...anyOf: Permission[]): Promise<UserRecord> {
  const user = await requireUser(req);
  if (!canAny(user, anyOf)) throw new HttpError(403, "Your role doesn't allow this. Ask an admin for access.");
  return user;
}

/**
 * Whether `me` may change `target` (details, password, role, removing): admins anyone; others only accounts with
 * strictly less access than their own (so never an admin, themselves, or someone in the same role).
 */
export function canManage(me: UserRecord, target: Principal & { username?: string }): boolean {
  return canManagePerm(me, target);
}

export const NOT_MANAGEABLE = "You can only change accounts with less access than your own.";

/**
 * What the user may do, for the login responses (/login, /me, Google): admin, their role and its permissions.
 * `staff` (any panel access without being an admin) is kept for older admin-panel and app versions.
 */
export function accessOf(user: UserRecord) {
  return {
    admin: !!user.admin,
    staff: !user.admin && hasPanel(user),
    role: user.admin ? "Admin" : (user.roleName ?? null),
    permissions: permissionsOf(user),
  };
}

/** The caller's address (behind Tailscale/Cloudflare it's in X-Forwarded-For). */
export function clientIp(req: Request): string {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
}

/** Admins and anyone with a role get the link to share the app; others get nothing. */
export function appLinkFor(req: Request, user: UserRecord): { appLink?: string } {
  if (!hasPanel(user)) return {};
  return { appLink: config.appDownloadUrl || `${publicOrigin(req)}/app.apk` };
}

/** This server's public address, for links that come back to it (payment return). */
export function publicOrigin(req: Request): string {
  if (deps.publicUrl) return deps.publicUrl;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
  return host ? `${proto}://${host}` : new URL(req.url).origin;
}
