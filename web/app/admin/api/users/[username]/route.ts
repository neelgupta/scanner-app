import { z } from "zod";
import { statusOf } from "@/lib/billing";
import { HttpError, deps, json, publicOrigin, readJson, requireAdmin, route } from "@/lib/http";
import { invoiceLink, sellerReady } from "@/lib/invoice";
import { ProfileFields, avatarUrl, firstIssue, toAvatar } from "@/lib/profile";
import { dayKey } from "@/lib/stats";

const DAYS = 30;

/**
 * Everything about one user for the admin panel's user page: profile, plan, activity (last 30 days and totals),
 * AI usage (since they joined) and payments. Card contents aren't here: they stay in the user's own Google Sheet.
 */
export const GET = route(async (req, ctx: Ctx) => {
  await requireAdmin(req);
  const user = await target(ctx);
  const origin = publicOrigin(req);
  const today = dayKey();
  const since = dayKey(new Date(Date.now() - (DAYS - 1) * 86400_000));
  const [photo, snapshot, account, settings, payments, invoice] = await Promise.all([
    deps.users.photo(user.username),
    deps.stats.snapshot(),
    deps.billing.account(user.username),
    deps.billing.settings(),
    deps.billing.payments(user.id),
    deps.billing.invoiceSettings(),
  ]);
  const ai = await deps.aiUsage.report({ from: user.created.slice(0, 10) < since ? user.created.slice(0, 10) : since, to: today, userId: user.id });
  const stats = snapshot.users[user.username];

  // One entry per day for the last 30 days (zeros where nothing happened).
  const days = Array.from({ length: DAYS }, (_, i) => {
    const date = dayKey(new Date(Date.now() - (DAYS - 1 - i) * 86400_000));
    const d = stats?.days[date];
    return { date, scans: d?.scans ?? 0, scanErrors: d?.scanErrors ?? 0, drafts: d?.drafts ?? 0, logins: d?.logins ?? 0 };
  });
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
      created: user.created,
      passwordChanged: user.passwordChanged ?? null,
      google: !!user.googleSub,
      removedAt: user.removedAt ?? null,
      photoUrl: photo ? avatarUrl(origin, user.username, photo.v, deps.sessionSecret) : null,
    },
    activity: {
      lastSeen: stats?.lastSeen ?? null,
      lastLogin: stats?.lastLogin ?? null,
      lastScan: stats?.lastScan ?? null,
      totalScans: stats?.totalScans ?? 0,
      last30: { scans: sum("scans"), scanErrors: sum("scanErrors"), drafts: sum("drafts"), logins: sum("logins") },
      days,
    },
    plan: user.admin ? null : { status: statusOf(account, settings), freeUsed: account.freeUsed, subscription: account.subscription ?? null },
    ai: { totals: ai.totals, byModel: ai.byModel, byPurpose: ai.byPurpose, recent: ai.recent.slice(0, 25), usdToInr: Number(process.env.USD_TO_INR) || 88 },
    payments: payments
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
  const me = await requireAdmin(req);
  const user = await target(ctx);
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
  const me = await requireAdmin(req);
  const user = await target(ctx);
  if (user.username === me.username) throw new HttpError(400, "You can't remove your own account.");
  if (user.admin && (await adminCount()) <= 1) throw new HttpError(400, "There must be at least one admin.");
  await deps.users.remove(user.username);
  // Soft delete: their usage, AI calls, plan and payments stay, so totals stay right and they can be restored.
  console.log(`admin ${me.username} removed user ${user.username}`);
  return json({ ok: true });
});

/** Brings a removed user back: they can log in again with their old password, and keep all their history. */
export const POST = route(async (req, ctx: Ctx) => {
  const me = await requireAdmin(req);
  const user = await target(ctx);
  if (!user.removedAt) throw new HttpError(400, "This user isn't removed.");
  await deps.users.restore(user.username);
  console.log(`admin ${me.username} restored ${user.username}`);
  return json({ ok: true });
});
