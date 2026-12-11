import { z } from "zod";
import { HttpError, accessOf, clientIp, deps, json, limits, readJson, route } from "@/lib/http";
import { createSession } from "@/lib/session";
import { redeemWebCode } from "@/lib/webLink";

const CodeIn = z.object({ code: z.string().min(20).max(100) });

/** The web portal swaps a one-time code from the app ("Open on the web") for a login of its own. */
export const POST = route(async (req) => {
  if (!deps.sessionSecret) throw new HttpError(500, "SESSION_SECRET is not set on the server.");
  if (!limits.login(`webcode:${clientIp(req)}`)) throw new HttpError(429, "Too many tries. Wait 15 minutes and try again.");
  const parsed = CodeIn.safeParse(await readJson(req));
  const username = parsed.success ? redeemWebCode(parsed.data.code) : null;
  const user = username ? await deps.users.find(username) : undefined;
  if (!user) throw new HttpError(401, "This link has expired or was already used. Open it again from the app, or log in below.");
  if (!user.admin) await deps.stats.record(user.username, "login");
  return json({
    token: createSession(user.username, deps.sessionSecret),
    user: { username: user.username, name: user.name ?? null, email: user.email ?? null, ...accessOf(user) },
  });
});
