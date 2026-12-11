import { cardReader, config } from "@/lib/config";
import { deps, json, requireUser, route } from "@/lib/http";
import { ownDataOnly } from "@/lib/permissions";
import { dayKey } from "@/lib/stats";

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_DAYS = 14;
const MAX_DAYS = 366;

/** Rupees per US dollar for the ₹ estimates (USD_TO_INR in .env; providers bill in dollars). */
const USD_TO_INR = Number(process.env.USD_TO_INR) || 88;

/**
 * The AI usage page: every AI call in a date range (?from=YYYY-MM-DD&to=YYYY-MM-DD, default the last 14 days),
 * optionally for one user (?user=), service (?provider=) or purpose (?purpose=scan|draft). Anyone with a role sees only
 * their own calls.
 */
export const GET = route(async (req) => {
  const me = await requireUser(req); // admins see everyone's; anyone else only their own (user portal)
  const own = ownDataOnly(me, req);
  const q = new URL(req.url).searchParams;
  const today = dayKey();
  let to = q.get("to") ?? "";
  let from = q.get("from") ?? "";
  if (!DATE.test(to) || to > today) to = today;
  if (!DATE.test(from)) from = dayKey(new Date(new Date(`${to}T12:00:00`).getTime() - (DEFAULT_DAYS - 1) * 86400_000));
  const earliest = dayKey(new Date(Date.now() - (MAX_DAYS - 1) * 86400_000));
  if (from < earliest) from = earliest;
  if (from > to) from = to;

  const filter = {
    from,
    to,
    userId: own ? me.id : q.get("user") || undefined,
    provider: q.get("provider") || undefined,
    purpose: q.get("purpose") || undefined,
  };
  const [report, all] = await Promise.all([deps.aiUsage.report(filter), deps.aiUsage.options()]);
  const options = own ? { ...all, users: all.users.filter((u) => u.id === me.id) } : all;
  const reader = cardReader();
  return json({
    range: { from, to, earliest },
    own,
    filter: { user: filter.userId ?? null, provider: filter.provider ?? null, purpose: filter.purpose ?? null },
    usdToInr: USD_TO_INR,
    // What reads cards right now, so the admin knows which services will show up.
    setup: {
      reader,
      ocr: reader === "azure" ? config.azure.docIntel.model : null,
      model: reader === "gemini" ? config.geminiModels[0] : reader === "none" ? null : config.openai.model,
    },
    options,
    ...report,
  });
});
