import { deps, json, requirePerm, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** The rule dialog's sender drop-down: active mailboxes only. */
export const GET = route(async (req) => {
  await requirePerm(req, "email", "view", { allUsers: true });
  return json({ accounts: await deps.mailAccounts.activeOptions() });
});
