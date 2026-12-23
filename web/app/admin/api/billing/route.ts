import { z } from "zod";
import { statusOf } from "@/lib/billing";
import { planView } from "@/lib/checkout";
import { HttpError, deps, json, publicOrigin, readJson, requirePanelUser, requirePerm, route } from "@/lib/http";
import { can } from "@/lib/permissions";
import { invoiceLink, sellerReady, stateOf } from "@/lib/invoice";

export const dynamic = "force-dynamic";

/**
 * The Plans page: settings, every plan (with how many users are on it), payments and totals. The Settings page reads
 * it too (free scans, invoice details), so either page's View permission will do.
 */
export const GET = route(async (req) => {
  const me = await requirePanelUser(req);
  const perms = await deps.roles.permissionsFor(me);
  if (!can(perms, "plans") && !can(perms, "settings")) throw new HttpError(403, "Your role doesn't allow this (Plans: view). Ask an admin.");
  const [settings, accounts, users, allPayments, plans, invoice] = await Promise.all([
    deps.billing.settings(),
    deps.billing.accounts(),
    deps.users.list(),
    deps.billing.payments(),
    deps.billing.plans(),
    deps.billing.invoiceSettings(),
  ]);
  const invoicesReady = sellerReady(invoice);
  const origin = publicOrigin(req);
  const now = new Date();
  const onPlan: Record<string, number> = {};
  let activeSubscribers = 0;
  for (const a of Object.values(accounts)) {
    const sub = a.subscription;
    if (sub && Date.parse(sub.expiresAt) > now.getTime()) {
      onPlan[sub.planId] = (onPlan[sub.planId] ?? 0) + 1;
      activeSubscribers++;
    }
  }
  const outOfScans = users.filter((u) => !u.admin && !u.removedAt && !statusOf(accounts[u.username] ?? { freeUsed: 0 }, settings, now).canScan).length;
  const payments = allPayments
    .filter((p) => p.status !== "failed")
    .sort((a, b) => (b.paidAt ?? b.created).localeCompare(a.paidAt ?? a.created));
  const paid = payments.filter((p) => p.status === "paid");
  return json({
    settings,
    paymentsEnabled: deps.payments.configured(),
    plans: plans.map((p) => ({ ...planView(p), active: p.active, created: p.created, subscribers: onPlan[p.id] ?? 0 })),
    invoice: { ...invoice, ready: invoicesReady, state: invoice.gstin ? stateOf(invoice.gstin) : null },
    payments: payments.slice(0, 500).map((p) => ({
      ...p,
      invoiceUrl: p.status === "paid" && p.invoiceNo && invoicesReady ? invoiceLink(origin, p.id, deps.sessionSecret) : null,
    })),
    totals: {
      revenue: paid.reduce((s, p) => s + p.total, 0),
      gst: paid.reduce((s, p) => s + p.gst, 0),
      paidCount: paid.length,
      activeSubscribers,
      outOfScans,
    },
  });
});

const SettingsIn = z.object({ freeScans: z.number().int().min(0).max(1000) });

/** Changes the number of free scans new and existing users get. */
export const PATCH = route(async (req) => {
  const { me } = await requirePerm(req, "settings", "edit");
  const parsed = SettingsIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Free scans must be a whole number from 0 to 1000.");
  const settings = await deps.billing.setSettings(parsed.data);
  console.log(`admin ${me.username} set free scans to ${settings.freeScans}`);
  return json({ settings });
});
