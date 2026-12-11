import { deps, json, readJson, requirePermission, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Email → Routing: every rule, with its mailbox as it is now. */
export const GET = route(async (req) => {
  await requirePermission(req, "email.manage");
  return json({ rules: await deps.mail.rules() });
});

/** A rule: this category is sent from this mailbox, at this time. One per category (409 for a second). */
export const POST = route(async (req) => {
  const me = await requirePermission(req, "email.manage");
  const id = await deps.mail.createRule(await readJson(req), me.username);
  console.log(`admin ${me.username} added email routing rule ${id}`);
  return json({ id }, 201);
});
