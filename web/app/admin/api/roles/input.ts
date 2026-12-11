import { z } from "zod";
import { HttpError } from "@/lib/http";
import { isPermission } from "@/lib/permissions";

export const RoleIn = z.object({
  name: z.string().trim().min(1, "Give the role a name.").max(40, "Keep the name under 40 characters."),
  description: z.string().trim().max(200, "Keep the description under 200 characters.").nullish(),
  permissions: z.array(z.string()).max(100).refine((list) => list.every(isPermission), "Unknown permission."),
});

export function parseRole(body: unknown) {
  const parsed = RoleIn.safeParse(body);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid role.");
  return parsed.data;
}
