import type { UsageFilter } from "@/lib/aiUsage";
import { dayKey } from "@/lib/stats";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_DAYS = 14;
const MAX_DAYS = 366;

/**
 * The AI usage page's range and filters from its query: ?from=YYYY-MM-DD&to=YYYY-MM-DD (default the last 14 days)
 * and optionally ?user= (id), ?provider=, ?purpose=. `onlyUserId` (a non-admin's own id) overrides ?user=.
 */
export function usageFilter(q: URLSearchParams, onlyUserId?: string): UsageFilter & { earliest: string } {
  const today = dayKey();
  let to = q.get("to") ?? "";
  let from = q.get("from") ?? "";
  if (!DATE.test(to) || to > today) to = today;
  if (!DATE.test(from)) from = dayKey(new Date(new Date(`${to}T12:00:00`).getTime() - (DEFAULT_DAYS - 1) * 86400_000));
  const earliest = dayKey(new Date(Date.now() - (MAX_DAYS - 1) * 86400_000));
  if (from < earliest) from = earliest;
  if (from > to) from = to;
  return {
    from,
    to,
    earliest,
    userId: onlyUserId ?? (q.get("user") || undefined),
    provider: q.get("provider") || undefined,
    purpose: q.get("purpose") || undefined,
  };
}
