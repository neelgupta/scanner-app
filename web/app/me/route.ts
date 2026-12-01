import { json, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = route((req) => {
  const user = requireUser(req);
  return json({ username: user.username, name: user.name ?? null, admin: !!user.admin });
});
