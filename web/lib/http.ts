/**
 * Shared pieces for the API route handlers in app/: dependencies, errors, auth and rate limits.
 * Errors always come back as JSON { detail: "…" }, which is what the mobile app shows to the user.
 */
import { ActivityStore, type Channel } from "./activity";
import { AiUsageStore, setAiUsageSink } from "./aiUsage";
import { BillingStore } from "./billing";
import { CardStore } from "./cards";
import { config, twoStepRequired } from "./config";
import { type Db, postgresPool, withMigrations } from "./db";
import { draftFollowUp } from "./draft";
import { planSearch } from "./search";
import { EmailStore, ensureEmailWorker } from "./email";
import { EventStore } from "./events";
import { LegalStore } from "./legal";
import { MailAccountStore } from "./mailAccounts";
import { MailError, MailService, ensureMailWorker } from "./mailSend";
import { askAboutCard, researchCard } from "./askCard";
import { NityaChatStore } from "./nityaChats";
import { NityaResearchStore } from "./nityaResearch";
import { MailTemplateStore } from "./mailTemplates";
import { CreditAlertStore } from "./creditAlerts";
import { PushTemplateStore } from "./pushTemplates";
import { ReminderSettings } from "./reminderSettings";
import { MailTriggers, rememberOrigin } from "./mailTriggers";
import { NetworkStore } from "./network";
import { PushStore } from "./push";
import { ExtractionError, extractCard } from "./extract";
import { type PaymentProvider, razorpay } from "./razorpay";
import { SecretStore, applySecrets } from "./secrets";
import { SecurityStore } from "./securityStore";
import { EmailCodes } from "./emailCodes";
import { ReportStore } from "./reports";
import { readSessionInfo } from "./session";
import { StatsStore } from "./stats";
import { type Action, type ModuleKey, type Permissions, MODULES, RoleStore, can } from "./roles";
import { needsTwoStep } from "./permissions";
import { type UserRecord, UserStore } from "./users";

/**
 * One connection pool per server (kept across Next.js dev reloads so they don't pile up). The migration check is
 * made fresh on each reload: kept with the pool, it would remember the old migrations list, and new code would query
 * columns that don't exist yet ("Something went wrong on the server") until a restart.
 */
const g = globalThis as { __nokardPool?: Db };
const db = withMigrations((g.__nokardPool ??= postgresPool(config.databaseUrl)));

/** System email (admin panel → Email): mailboxes, templates, routing and logs. */
const mailAccounts = new MailAccountStore(db);
const mail = new MailService(db, mailAccounts);
const push = new PushStore(db);
const reminders = new ReminderSettings(db);
const mailTemplates = new MailTemplateStore(db);
const users = new UserStore(db);
const roles = new RoleStore(db);
const billing = new BillingStore(db);
const mailTriggers = new MailTriggers(db, mail, mailTemplates, users, billing, push, reminders);

/** What the routes use. Tests swap these for fakes. */
export const deps = {
  users,
  roles,
  stats: new StatsStore(db),
  billing,
  cards: new CardStore(db),
  aiUsage: new AiUsageStore(db),
  secrets: new SecretStore(db),
  security: new SecurityStore(db),
  emailCodes: new EmailCodes(db),
  email: new EmailStore(db),
  events: new EventStore(db),
  legal: new LegalStore(db),
  activity: new ActivityStore(db),
  nityaChats: new NityaChatStore(db),
  nityaResearch: new NityaResearchStore(db),
  network: new NetworkStore(db),
  push,
  reports: new ReportStore(db, Number(process.env.USD_TO_INR) || 88),
  mailAccounts,
  mail,
  mailTemplates,
  mailTriggers,
  creditAlerts: new CreditAlertStore(db, mail),
  pushTemplates: new PushTemplateStore(db, push, users, mailTriggers),
  reminders,
  payments: razorpay(config.razorpay.keyId, config.razorpay.keySecret) as PaymentProvider,
  publicUrl: config.publicUrl,
  sessionSecret: config.sessionSecret,
  extract: extractCard as (front: Buffer, back?: Buffer) => ReturnType<typeof extractCard>,
  draft: draftFollowUp as typeof draftFollowUp,
  search: planSearch as typeof planSearch,
  ask: askAboutCard as typeof askAboutCard,
  research: researchCard as typeof researchCard,
  scansPerHour: config.scansPerHour,
  apkPath: config.apkPath,
};

/** The Razorpay client made from the admin panel's keys (replaced when they change; tests may swap deps.payments). */
let ownPayments = deps.payments;

/**
 * Loads the API keys from the admin panel (Settings) into `config`, at most every 15 seconds per server
 * (right away after the admin saves them). Every route runs this first, so a change needs no restart.
 */
const keysState = globalThis as { __nokardKeysAt?: number };
export async function syncApiKeys(force = false): Promise<void> {
  if (!force && Date.now() - (keysState.__nokardKeysAt ?? 0) < 15_000) return;
  const { values } = await deps.secrets.load();
  keysState.__nokardKeysAt = Date.now();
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

/** The minute worker's other jobs: date-based emails, and settling payments left waiting after their link closed. */
export async function workerExtras() {
  await deps.mailTriggers.checkDates().catch((e) => console.warn(`Date-based emails: ${(e as Error).message}`));
  await deps.creditAlerts.check().catch((e) => console.warn(`Low-credit alerts: ${(e as Error).message}`));
  const { settleStalePayments } = await import("./checkout"); // imported here: checkout.ts imports this file
  await settleStalePayments().catch((e) => console.warn(`Payment check: ${(e as Error).message}`));
}

export const json = (data: unknown, status = 200, headers?: HeadersInit) => Response.json(data, { status, headers });

/**
 * What the server records in User activity: method, address and the action's name (lib/activityNames.ts). Only for
 * signed-in app users, after the request worked ("fail": also when it didn't). Screens come from the app itself.
 */
const ROUTE_ACTIONS: { method: string; path: RegExp; name: string; fail?: string }[] = [
  { method: "POST", path: /^\/scan$/, name: "scan", fail: "scan_failed" },
  { method: "POST", path: /^\/cards$/, name: "card_saved" },
  { method: "PATCH", path: /^\/cards\/[^/]+$/, name: "card_edited" },
  { method: "DELETE", path: /^\/cards\/[^/]+$/, name: "card_deleted" },
  { method: "POST", path: /^\/draft$/, name: "message_drafted" },
  { method: "POST", path: /^\/search$/, name: "searched" },
  { method: "POST", path: /^\/ask$/, name: "asked_nitya" },
  { method: "POST", path: /^\/ask\/research$/, name: "researched" },
  { method: "POST", path: /^\/email\/templates$/, name: "email_template_created" },
  { method: "PUT", path: /^\/email\/templates\/[^/]+$/, name: "email_template_edited" },
  { method: "DELETE", path: /^\/email\/templates\/[^/]+$/, name: "email_template_deleted" },
  { method: "POST", path: /^\/email\/gmail$/, name: "gmail_connected" },
  { method: "DELETE", path: /^\/email\/gmail$/, name: "gmail_disconnected" },
  { method: "POST", path: /^\/email\/send$/, name: "email_sent" },
  { method: "POST", path: /^\/events$/, name: "event_created" },
  { method: "PUT", path: /^\/events\/current$/, name: "event_selected" },
  { method: "DELETE", path: /^\/network$/, name: "network_off" },
  { method: "POST", path: /^\/billing\/checkout$/, name: "checkout_started" },
  { method: "PATCH", path: /^\/me$/, name: "profile_updated" },
  { method: "DELETE", path: /^\/me$/, name: "account_deleted" },
];

/** Who made each request (set by requireUser), for recording the action once the route has answered. */
const requestUser = new WeakMap<Request, UserRecord>();
/** Which kind of login each request came with (set by requireUser). */
const requestSession = new WeakMap<Request, { panel: boolean; mfa: boolean }>();

/** Where a request came from: the web panel says so (X-Client: web); the app sends X-Client: app/<version>. */
export function clientOf(req: Request): { channel: Channel; appVersion: string | null } {
  const c = req.headers.get("x-client") ?? "";
  if (c === "web") return { channel: "web", appVersion: null };
  const v = /^app\/([\w.+-]{1,30})$/.exec(c)?.[1] ?? null;
  return { channel: "app", appVersion: v };
}

function recordAction(req: Request, res: Response) {
  const user = requestUser.get(req);
  if (!user || user.admin) return;
  const path = new URL(req.url).pathname;
  const a = ROUTE_ACTIONS.find((r) => r.method === req.method && r.path.test(path));
  // 402: out of scans (the paywall), worth seeing on its own.
  const name = a && (res.ok ? a.name : res.status === 402 ? "out_of_scans" : res.status >= 400 && res.status !== 401 ? a.fail : undefined);
  if (!name) return;
  void deps.activity.log(user, { kind: "action", name, ...clientOf(req) });
}

/** Wraps a route handler so thrown errors become { detail } JSON responses. */
export function route<A extends unknown[]>(fn: (req: Request, ...rest: A) => Promise<Response> | Response) {
  return async (req: Request, ...rest: A): Promise<Response> => {
    try {
      await syncApiKeys().catch((e) => console.warn(`Couldn't load the API keys: ${(e as Error).message}`));
      // The template email sender: normally started with the server (instrumentation.ts); this covers a server
      // that was already running when it was added, or where that didn't run.
      ensureEmailWorker(deps.email, () => syncApiKeys());
      // System email: scheduled sends and the date-based automatic emails (see lib/mailSend.ts).
      ensureMailWorker(deps.mail, () => syncApiKeys(), workerExtras);
      rememberOrigin(publicOrigin(req));
      const res = await fn(req, ...rest);
      recordAction(req, res);
      return res;
    } catch (e) {
      const res =
        e instanceof HttpError || e instanceof ExtractionError || e instanceof MailError
          ? json({ detail: e.message }, e.status)
          : (console.error(e), json({ detail: "Something went wrong on the server." }, 500));
      recordAction(req, res);
      return res;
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
  draft: rateLimiter(() => 120, 60 * 60 * 1000),
  search: rateLimiter(() => 200, 60 * 60 * 1000),
  ask: rateLimiter(() => 100, 60 * 60 * 1000), // Ask Nitya questions (each one searches the web)
  register: rateLimiter(() => 5, 60 * 60 * 1000), // per address: slows fake sign-ups for free scans
  network: rateLimiter(() => 1500, 60 * 60 * 1000), // per user: My network map (reloads every 5 s, plus location updates)
  // Per address, for the public event forms: high, as a venue's Wi-Fi puts many visitors behind one.
  visitor: rateLimiter(() => 100, 60 * 60 * 1000),
};

export function resetLimits() {
  for (const l of Object.values(limits)) l.reset();
}

/** The logged-in user from "Authorization: Bearer <token>", or a 401. */
export async function requireUser(req: Request): Promise<UserRecord> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const session = token && deps.sessionSecret ? readSessionInfo(token, deps.sessionSecret) : null;
  const user = session ? await deps.users.find(session.username) : undefined;
  // A password reset signs out every login made before it; a login from before the account existed belongs to a
  // removed user who had the same username, so it never works for the new one.
  const stale =
    !!user &&
    !!session &&
    (session.issuedAt < Date.parse(user.created) - 1000 || (!!user.passwordChanged && session.issuedAt < Date.parse(user.passwordChanged)));
  if (!session || !user || stale) throw new HttpError(401, "Your login has expired or the account was removed. Please log in again.");
  if (!user.admin) await deps.stats.record(user.username, "seen");
  requestUser.set(req, user);
  requestSession.set(req, session);
  return user;
}

/**
 * A user signed in through the admin panel's login (see lib/panelLogin.ts), with the second step if their role needs
 * it (checked on every request, so a role given more access asks for it at once). Every /admin/api route needs this: the app's 30-day login isn't enough.
 */
export async function requirePanelUser(req: Request): Promise<UserRecord> {
  const user = await requireUser(req);
  const session = requestSession.get(req)!;
  const missingCode = !session.mfa && twoStepRequired() && needsTwoStep(await deps.roles.permissionsFor(user));
  if (!session.panel || missingCode) throw new HttpError(401, "Please log in to the admin panel again.");
  return user;
}

export async function requireAdmin(req: Request): Promise<UserRecord> {
  const user = await requirePanelUser(req);
  if (!user.admin) throw new HttpError(403, "Only admins can do this.");
  return user;
}

/**
 * The signed-in user, if their role allows this action on this web panel page (admins may do everything). `only` is
 * set on the pages that show users' data when the role sees only the person's own: limit the data to that user.
 */
export async function requirePerm(
  req: Request,
  module: ModuleKey,
  action: Action = "view",
  /** Shared settings (e.g. email templates): a role that sees only its own data may not use them. */
  opts: { allUsers?: boolean } = {},
): Promise<{ me: UserRecord; perms: Permissions; only?: UserRecord }> {
  const me = await requirePanelUser(req);
  const perms = await deps.roles.permissionsFor(me);
  const label = MODULES.find((m) => m.key === module)?.label ?? module;
  if (!can(perms, module, action)) throw new HttpError(403, `Your role doesn't allow this (${label}: ${action}). Ask an admin.`);
  const scoped = MODULES.find((m) => m.key === module)?.scoped;
  const only = scoped && perms[module]?.scope !== "all" ? me : undefined;
  if (only && opts.allUsers) throw new HttpError(403, `Your role sees only your own data on ${label}, so this isn't available. Ask an admin.`);
  return { me, perms, only };
}

/** Only admins may change admins. */
export function canManage(me: UserRecord, target: { admin?: boolean }): boolean {
  return !!me.admin || !target.admin;
}

/**
 * The caller's address, for login and sign-up limits. A caller can write anything at the start of X-Forwarded-For;
 * only the last entry is added by the proxy in front of this server (Cloud Run, a Cloudflare tunnel, Tailscale). With
 * another proxy in front of that one, set TRUSTED_IP_HEADER (Cloudflare: cf-connecting-ip).
 */
export function clientIp(req: Request): string {
  const header = process.env.TRUSTED_IP_HEADER?.trim();
  const trusted = header ? req.headers.get(header)?.trim() : "";
  return trusted || (req.headers.get("x-forwarded-for") ?? "").split(",").at(-1)!.trim() || req.headers.get("x-real-ip") || "unknown";
}

/** This server's public address, for links that come back to it (payment return). */
/** Admins, and roles with "Share the app", get the link to share the app; others get nothing. */
export async function appLinkFor(req: Request, user: UserRecord): Promise<{ appLink?: string }> {
  if (!can(await deps.roles.permissionsFor(user), "shareApp")) return {};
  return { appLink: config.appDownloadUrl || `${publicOrigin(req)}/app.apk` };
}

export function publicOrigin(req: Request): string {
  if (deps.publicUrl) return deps.publicUrl;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
  return host ? `${proto}://${host}` : new URL(req.url).origin;
}
