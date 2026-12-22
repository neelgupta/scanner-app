import { z } from "zod";
import { CLIENT_ACTIONS } from "@/lib/activityNames";
import { HttpError, clientOf, deps, json, readJson, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

const Item = z.object({
  kind: z.enum(["screen", "action"]),
  name: z.string().regex(/^[a-z][a-z0-9_]{1,59}$/),
  screen: z.string().regex(/^[a-z][a-z0-9_]{1,59}$/).nullish(),
  /** When it happened on the phone (sent in batches); clamped to the last day. */
  at: z.string().datetime().optional(),
  /** Only for crashes: the error text (short). */
  error: z.string().max(300).optional(),
});
const ActivityIn = z.object({ events: z.array(Item).min(1).max(100) });

/**
 * The app (and web panel) report what the server doesn't see: screens opened, and a few actions done on the phone
 * (opened WhatsApp, connected Google Drive, …). Shown in the admin panel's User activity.
 */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  if (user.admin) return json({ ok: true });
  const parsed = ActivityIn.safeParse(await readJson(req, 64 * 1024));
  if (!parsed.success) throw new HttpError(400, "Invalid activity.");
  const now = Date.now();
  const from = clientOf(req);
  const items = parsed.data.events
    .filter((e) => e.kind === "screen" || (CLIENT_ACTIONS as readonly string[]).includes(e.name))
    .map((e) => {
      const t = e.at ? Date.parse(e.at) : now;
      return {
        kind: e.kind,
        name: e.name,
        screen: e.screen ?? null,
        at: new Date(Math.min(now, Math.max(now - 86_400_000, t))),
        detail: e.name === "app_crashed" && e.error ? { error: e.error } : null,
        ...from,
      };
    });
  await deps.activity.log(user, items);
  return json({ ok: true });
});
