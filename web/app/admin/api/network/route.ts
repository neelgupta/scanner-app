import { deps, json, requirePermission, route } from "@/lib/http";
import { SEEN_WITHIN_HOURS } from "@/lib/network";

export const dynamic = "force-dynamic";

/** Live map (admins only: it shows where people are): everyone with My network on, most recently seen first. */
export const GET = route(async (req) => {
  await requirePermission(req, "network.view");
  return json({ seenWithinHours: SEEN_WITHIN_HOURS, members: await deps.network.all() });
});
