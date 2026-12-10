import { deps, json, requireAdmin, route } from "@/lib/http";
import { logFilter } from "@/lib/mailLogQuery";

export const dynamic = "force-dynamic";

/** Email → Logs: one row per attempt, newest first, filtered. */
export const GET = route(async (req) => {
  await requireAdmin(req);
  return json(await deps.mail.logs(logFilter(req.url)));
});
