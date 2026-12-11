import { deps, json, requirePermission, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** The rule dialog's sender drop-down: active mailboxes only. */
export const GET = route(async (req) => {
  await requirePermission(req, "email.manage");
  return json({ accounts: await deps.mailAccounts.activeOptions() });
});
