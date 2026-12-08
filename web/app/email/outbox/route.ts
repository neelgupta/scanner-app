import { deps, json, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The latest template emails (waiting, scheduled, sent and failed), or with ?cards=id,id every email for those. */
export const GET = route(async (req) => {
  const user = await requireUser(req);
  const param = new URL(req.url).searchParams.get("cards");
  const cardIds = param === null ? undefined : param.split(",").filter((id) => UUID.test(id)).slice(0, 500);
  return json({ emails: await deps.email.outbox(user.id, 100, cardIds) });
});
