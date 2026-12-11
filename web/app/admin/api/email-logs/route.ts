import { deps, json, requirePermission, route } from "@/lib/http";
import { logFilter } from "@/lib/mailLogQuery";

export const dynamic = "force-dynamic";

/** Email → Logs: one row per attempt, newest first, filtered. */
export const GET = route(async (req) => {
  await requirePermission(req, "email.logs");
  return json(await deps.mail.logs(logFilter(req.url)));
});
