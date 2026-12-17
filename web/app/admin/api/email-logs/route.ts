import { deps, json, requirePerm, route } from "@/lib/http";
import { logFilter } from "@/lib/mailLogQuery";

export const dynamic = "force-dynamic";

/** Email → Logs: one row per attempt, newest first, filtered (a role with own data: only emails sent to them). */
export const GET = route(async (req) => {
  const { only } = await requirePerm(req, "email", "view");
  return json(await deps.mail.logs({ ...logFilter(req.url), username: only?.username }));
});
