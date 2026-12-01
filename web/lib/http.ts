/**
 * Shared pieces for the API route handlers in app/: dependencies, errors, auth and rate limits.
 * Errors always come back as JSON { detail: "…" }, which is what the mobile app shows to the user.
 */
import { config } from "./config";
import { draftFollowUp } from "./draft";
import { ExtractionError, extractCard } from "./extract";
import { readSessionInfo } from "./session";
import { StatsStore } from "./stats";
import { type UserRecord, UserStore } from "./users";

/** What the routes use. Tests swap these for fakes. */
export const deps = {
  users: new UserStore(config.usersFile),
  stats: new StatsStore(config.statsFile),
  sessionSecret: config.sessionSecret,
  extract: extractCard as (front: Buffer, back?: Buffer) => ReturnType<typeof extractCard>,
  draft: draftFollowUp as typeof draftFollowUp,
  scansPerHour: config.scansPerHour,
  apkPath: config.apkPath,
};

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
      return await fn(req, ...rest);
    } catch (e) {
      if (e instanceof HttpError || e instanceof ExtractionError) return json({ detail: e.message }, e.status);
      console.error(e);
      return json({ detail: "Something went wrong on the server." }, 500);
    }
  };
}

/** Parses a JSON body (max 100 KB). */
export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (text.length > 100 * 1024) throw new HttpError(413, "Request is too large.");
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
};

export function resetLimits() {
  for (const l of Object.values(limits)) l.reset();
}

/** The logged-in user from "Authorization: Bearer <token>", or a 401. */
export function requireUser(req: Request): UserRecord {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const session = token && deps.sessionSecret ? readSessionInfo(token, deps.sessionSecret) : null;
  const user = session ? deps.users.find(session.username) : undefined;
  // A password reset signs out every login made before it.
  const stale = user?.passwordChanged && session && session.issuedAt < Date.parse(user.passwordChanged);
  if (!session || !user || stale) throw new HttpError(401, "Your login has expired or the account was removed. Please log in again.");
  if (!user.admin) deps.stats.record(user.username, "seen");
  return user;
}

export function requireAdmin(req: Request): UserRecord {
  const user = requireUser(req);
  if (!user.admin) throw new HttpError(403, "Only admins can do this.");
  return user;
}

/** users.json is read-only on Cloud Run (a mounted secret): explain instead of failing with EROFS. */
export async function writingUsers<T>(fn: () => T | Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "EROFS" || code === "EACCES" || code === "EPERM")
      throw new HttpError(409, "The user list is read-only on this server. Manage users with npm run users on the computer, then push.");
    throw e;
  }
}
