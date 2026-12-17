import { cardReader, config } from "@/lib/config";
import { deps, json, mineOnly, requirePanel, route } from "@/lib/http";
import { usageFilter } from "./filter";

export const dynamic = "force-dynamic";

/** Rupees per US dollar for the ₹ estimates (USD_TO_INR in .env; providers bill in dollars). */
const USD_TO_INR = Number(process.env.USD_TO_INR) || 88;

/**
 * The AI usage page: totals and breakdowns of the AI calls in a date range (?from=YYYY-MM-DD&to=YYYY-MM-DD, default
 * the last 14 days), optionally for one user (?user=), service (?provider=) or purpose (?purpose=). The calls
 * themselves come a page at a time from ./calls. A non-admin sees only their own calls.
 */
export const GET = route(async (req) => {
  const only = mineOnly(await requirePanel(req));
  const { earliest, ...filter } = usageFilter(new URL(req.url).searchParams, only?.id);
  const { from, to } = filter;
  const [{ recent: _recent, ...report }, options] = await Promise.all([deps.aiUsage.report(filter), deps.aiUsage.options(only?.id)]);
  const reader = cardReader();
  return json({
    range: { from, to, earliest },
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
