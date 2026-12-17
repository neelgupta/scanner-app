import { deps, json, requirePerm, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Emails waiting for their send time (a routing rule's timing), soonest first. */
export const GET = route(async (req) => {
  const { only } = await requirePerm(req, "email", "view");
  return json({ scheduled: await deps.mail.scheduled(200, only?.username) });
});
