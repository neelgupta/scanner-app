import { deps, json, mineOnly, requirePanel, route } from "@/lib/http";
import { usageFilter } from "../filter";

export const dynamic = "force-dynamic";

const MAX_LIMIT = 10_000; // a CSV export asks for everything in the range at once

/** One page of the AI usage page's calls (same range and filters as /admin/api/ai-usage), with ?offset= and ?limit=. */
export const GET = route(async (req) => {
  const only = mineOnly(await requirePanel(req));
  const q = new URL(req.url).searchParams;
  const offset = Math.max(0, Math.floor(Number(q.get("offset")) || 0));
  const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number(q.get("limit")) || 50)));
  return json(await deps.aiUsage.calls(usageFilter(q, only?.id), offset, limit));
});
