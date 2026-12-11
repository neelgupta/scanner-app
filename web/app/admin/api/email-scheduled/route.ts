import { deps, json, requirePermission, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Emails waiting for their send time (a routing rule's timing), soonest first. */
export const GET = route(async (req) => {
  await requirePermission(req, "email.logs");
  return json({ scheduled: await deps.mail.scheduled() });
});
