import { z } from "zod";
import { HttpError, deps, json, readJson, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

const In = z.object({ token: z.string().min(20).max(500), platform: z.string().max(20).optional() });

/** The app registers its phone for push notifications (the Firebase token), and removes it when logging out. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  const p = In.safeParse(await readJson(req, 4 * 1024));
  if (!p.success) throw new HttpError(400, "Invalid token.");
  await deps.push.saveToken(user.id, p.data.token, p.data.platform ?? null);
  return json({ ok: true });
});

export const DELETE = route(async (req) => {
  const user = await requireUser(req);
  const p = In.safeParse(await readJson(req, 4 * 1024));
  if (!p.success) throw new HttpError(400, "Invalid token.");
  await deps.push.removeToken(user.id, p.data.token);
  return json({ ok: true });
});
