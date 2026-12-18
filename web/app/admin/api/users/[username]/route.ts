import { z } from "zod";
import { statusOf } from "@/lib/billing";
import { HttpError, canManage, deps, json, publicOrigin, readJson, requirePerm, route } from "@/lib/http";
import { invoiceLink, sellerReady } from "@/lib/invoice";
import { ProfileFields, avatarUrl, firstIssue, toAvatar } from "@/lib/profile";
import { dayKey } from "@/lib/stats";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_DAYS = 14;
/** Day-by-day counts are kept for 120 days. */
const MAX_DAYS = 120;
const STATUSES = ["paid", "created", "expired", "failed"];

/**
 * Everything about one user for the admin panel's user page: profile, plan, activity (last 30 days and totals),
 * AI usage and payments, and the cards they saved (with whether each is in their Google Sheet yet).
 */
export const GET = route(async (req, ctx: Ctx) => {
  await requirePerm(req, "users", "view");
  const user = await target(ctx);
  const origin = publicOrigin(req);
  // Filters: ?from=&to= (local dates; default the last 14 days), ?provider= and ?purpose= for AI usage,
  // ?status= for payments.
  const q = new URL(req.url).searchParams;
  const today = dayKey();
  const earliest = dayKey(new Date(Date.now() - (MAX_DAYS - 1) * 86400_000));
  let to = q.get("to") ?? "";
  let from = q.get("from") ?? "";
  if (!DATE.test(to) || to > today) to = today;
  if (!DATE.test(from)) from = dayKey(new Date(new Date(`${to}T12:00:00`).getTime() - (DEFAULT_DAYS - 1) * 86400_000));
  if (from < earliest) from = earliest;
  if (from > to) from = to;
  const provider = q.get("provider") || undefined;
  const purpose = q.get("purpose") || undefined;
  const status = STATUSES.includes(q.get("status") ?? "") ? q.get("status")! : undefined;
  const drive = q.get("drive") === "synced" || q.get("drive") === "not_synced" ? (q.get("drive") as "synced" | "not_synced") : undefined;
  const [photo, snapshot, account, settings, payments, invoice, cardCounts, cardList] = await Promise.all([
    deps.users.photo(user.username),
    deps.stats.snapshot(),
    deps.billing.account(user.username),
    deps.billing.settings(),
    deps.billing.payments(user.id),
    deps.billing.invoiceSettings(),
    deps.cards.counts(user.id),
    deps.cards.listAll(user.id, { drive, limit: 1000 }),
  ]);
  const ai = await deps.aiUsage.report({ from, to, userId: user.id, provider, purpose });
  const stats = snapshot.users[user.username];

  // One entry per day in the range (zeros where nothing happened).
  const days: { date: string; scans: number; scanErrors: number; drafts: number; logins: number }[] = [];
  for (const d = new Date(`${from}T12:00:00`); dayKey(d) <= to && days.length <= MAX_DAYS; d.setDate(d.getDate() + 1)) {
    const date = dayKey(d);
    const c = stats?.days[date];
    days.push({ date, scans: c?.scans ?? 0, scanErrors: c?.scanErrors ?? 0, drafts: c?.drafts ?? 0, logins: c?.logins ?? 0 });
  }
  // Payments made (or started) on a local day in the range, optionally with one status.
  const inRange = (iso: string) => {
    const day = dayKey(new Date(iso));
    return day >= from && day <= to;
  };
  const shownPayments = payments.filter((p) => inRange(p.paidAt ?? p.created) && (!status || p.status === status));
  const sum = (k: "scans" | "scanErrors" | "drafts" | "logins") => days.reduce((n, d) => n + d[k], 0);
  const invoicesReady = sellerReady(invoice);

  return json({
    user: {
      id: user.id,
      username: user.username,
      name: user.name ?? null,
      email: user.email ?? null,
      phone: user.phone ?? null,
      admin: !!user.admin,
      roleId: user.roleId ?? null,
      created: user.created,
      passwordChanged: user.passwordChanged ?? null,
      google: !!user.googleSub,
      removedAt: user.removedAt ?? null,
      deletedByUser: !!user.deletedByUser,
      photoUrl: photo ? avatarUrl(origin, user.username, photo.v, deps.sessionSecret) : null,
    },
    activity: {
      lastSeen: stats?.lastSeen ?? null,
      lastLogin: stats?.lastLogin ?? null,
      lastScan: stats?.lastScan ?? null,
      totalScans: stats?.totalScans ?? 0,
      inRange: { scans: sum("scans"), scanErrors: sum("scanErrors"), drafts: sum("drafts"), logins: sum("logins") },
      days,
    },
    plan: user.admin ? null : { status: statusOf(account, settings), freeUsed: account.freeUsed, subscription: account.subscription ?? null },
    ai: { totals: ai.totals, byModel: ai.byModel, byPurpose: ai.byPurpose, recent: ai.recent.slice(0, 25), usdToInr: Number(process.env.USD_TO_INR) || 88 },
    range: { from, to, earliest, days: days.length },
    filter: { provider: provider ?? null, purpose: purpose ?? null, status: status ?? null, drive: drive ?? null },
    cards: {
      counts: cardCounts,
      // Saved on a local day in the range (and with this drive status, if chosen); newest first.
      list: cardList
        .filter((c) => inRange(c.created))
        .slice(0, 200)
        .map((c) => ({ id: c.id, created: c.created, record: c.record, drive: c.drive, syncedAt: c.syncedAt, deletedAt: c.deletedAt, savedAt: c.savedAt })),
    },
    payments: shownPayments
      .sort((a, b) => (b.paidAt ?? b.created).localeCompare(a.paidAt ?? a.created))
      .map((p) => ({
        ...p,
        invoiceUrl: p.status === "paid" && p.invoiceNo && invoicesReady ? invoiceLink(origin, p.id, deps.sessionSecret) : null,
      })),
  });
});

type Ctx = { params: Promise<{ username: string }> };

/** Only the fields sent are changed. photo: a data URL to set it, null to remove it. The username can't change. */
const UpdateUserIn = z.object({
  name: z.union([ProfileFields.name, z.null()]).optional(),
  email: ProfileFields.email.optional(),
  phone: ProfileFields.phone.optional(),
  photo: ProfileFields.photo.optional(),
});

async function target(ctx: Ctx) {
  const user = await deps.users.findAny(decodeURIComponent((await ctx.params).username));
  if (!user) throw new HttpError(404, "No such user.");
  return user;
}

const adminCount = async () => (await deps.users.list()).filter((u) => u.admin && !u.removedAt).length;

/** Edits a user's details: full name, email, mobile and profile photo. */
export const PATCH = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "users", "edit");
  const user = await target(ctx);
  if (!canManage(me, user)) throw new HttpError(403, "Only admins can change admins.");
  const parsed = UpdateUserIn.safeParse(await readJson(req, 5 * 1024 * 1024));
  if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
  const { name, email, phone, photo } = parsed.data;
  if (email && (await deps.users.emailTaken(email, user.username))) throw new HttpError(409, "Another account already uses this email.");
  let jpeg: Buffer | undefined;
  try {
    if (photo) jpeg = await toAvatar(photo);
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  await deps.users.update(user.username, { name, email, phone });
  if (jpeg) await deps.users.setPhoto(user.username, jpeg);
  else if (photo === null) await deps.users.clearPhoto(user.username);
  console.log(`admin ${me.username} edited ${user.username}`);
  return json({ ok: true });
});

/** Removes the user; they're signed out immediately. */
export const DELETE = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "users", "delete");
  const user = await target(ctx);
  if (user.username === me.username) throw new HttpError(400, "You can't remove your own account.");
  if (!canManage(me, user)) throw new HttpError(403, "Only admins can remove admins.");
  if (user.admin && (await adminCount()) <= 1) throw new HttpError(400, "There must be at least one admin.");
  await deps.users.remove(user.username);
  // Soft delete: their usage, AI calls, plan and payments stay, so totals stay right and they can be restored.
  console.log(`admin ${me.username} removed user ${user.username}`);
  return json({ ok: true });
});

/** Brings a removed user back: they can log in again with their old password, and keep all their history. */
export const POST = route(async (req, ctx: Ctx) => {
  // Restoring undoes a removal, so it takes the same permission.
  const { me } = await requirePerm(req, "users", "delete");
  const user = await target(ctx);
  if (!user.removedAt) throw new HttpError(400, "This user isn't removed.");
  if (user.deletedByUser) throw new HttpError(400, "This user deleted their own account, so their data is gone and it can't be restored.");
  await deps.users.restore(user.username);
  console.log(`admin ${me.username} restored ${user.username}`);
  return json({ ok: true });
});
