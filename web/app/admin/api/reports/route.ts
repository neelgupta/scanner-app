import { HttpError, deps, json, requirePerm, route } from "@/lib/http";
import { type Group, MAX_DAYS, addDays, autoGroup, daysBetween } from "@/lib/reports";
import { dayKey } from "@/lib/stats";

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const GROUPS = ["day", "week", "month"];

/**
 * The Reports page: ?from=YYYY-MM-DD&to=YYYY-MM-DD (default the last 30 days, up to a year) and
 * ?group=day|week|month (default: by the range's length). A role with own data gets only the caller's numbers.
 */
export const GET = route(async (req) => {
  const { only } = await requirePerm(req, "reports", "view");
  const q = new URL(req.url).searchParams;
  const today = dayKey();
  let to = q.get("to") ?? "";
  let from = q.get("from") ?? "";
  if (!DATE.test(to) || to > today) to = today;
  if (!DATE.test(from)) from = addDays(to, -29);
  if (from > to) throw new HttpError(400, "The start date is after the end date.");
  if (daysBetween(from, to) > MAX_DAYS) from = addDays(to, -(MAX_DAYS - 1));
  const g = q.get("group") ?? "";
  const group = (GROUPS.includes(g) ? g : autoGroup(daysBetween(from, to))) as Group;
  return json(await deps.reports.report(from, to, group, only?.username));
});
