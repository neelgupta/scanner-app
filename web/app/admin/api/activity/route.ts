import { deps, json, requirePerm, route } from "@/lib/http";
import { planStates } from "./plans";

export const dynamic = "force-dynamic";

/** User activity: every app user's journey, last activity and plan (the page filters and pages them itself). */
export const GET = route(async (req) => {
  await requirePerm(req, "activity", "view");
  return json({ users: await deps.activity.users(await planStates()) });
});
