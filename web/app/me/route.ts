import { deps, json, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  return json({
    username: user.username,
    name: user.name ?? null,
    admin: !!user.admin,
    ...(user.admin ? {} : { plan: await deps.billing.status(user.username) }),
  });
});
