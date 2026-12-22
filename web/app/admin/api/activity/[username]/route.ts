import { z } from "zod";
import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";
import { planStates } from "../plans";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ username: string }> };

async function target(ctx: Ctx) {
  const user = await deps.users.findAny(decodeURIComponent((await ctx.params).username));
  if (!user || user.admin) throw new HttpError(404, "No such user.");
  return user;
}

const Filters = z.object({
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().refine((n) => [25, 50, 100].includes(n)).default(50),
  group: z.enum(["screen", "account", "scan", "contacts", "followup", "email", "nitya", "plan", "crash", "support"]).optional(),
  channel: z.enum(["app", "web", "support"]).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** One user: their journey and summary, and a page of their timeline (newest first) with the filters applied. */
export const GET = route(async (req, ctx: Ctx) => {
  await requirePerm(req, "activity", "view");
  const user = await target(ctx);
  const q = Object.fromEntries([...new URL(req.url).searchParams].filter(([, v]) => v !== ""));
  const parsed = Filters.safeParse(q);
  if (!parsed.success) throw new HttpError(400, "Invalid filters.");
  const { page, size, ...f } = parsed.data;
  const [[summary], timeline] = await Promise.all([
    deps.activity.users(await planStates(), { username: user.username }),
    deps.activity.timeline(user.username, { ...f, offset: (page - 1) * size, limit: size }),
  ]);
  return json({ user: summary, ...timeline, page, size });
});

const NoteIn = z.object({
  note: z.string().trim().min(1, "Write what happened.").max(2000),
  outcome: z.enum(["reached", "no_answer", "will_return", "not_interested", "issue", "other"]),
  via: z.enum(["call", "whatsapp", "email", "other"]),
});

/** Support adds a note: how they contacted the user and what happened. Shows in the timeline. */
export const POST = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "activity", "create");
  const user = await target(ctx);
  const parsed = NoteIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid note.");
  await deps.activity.log(user, {
    kind: "note",
    name: "support_note",
    channel: "support",
    detail: { ...parsed.data, by: me.name || me.username },
  });
  return json({ ok: true }, 201);
});
