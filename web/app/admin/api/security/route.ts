import { z } from "zod";
import { twoStepRequired } from "@/lib/config";
import { HttpError, deps, json, readJson, requireAdmin, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Settings → Security (admins): the recent logins, and the signed-in admin's own two-step login. */
export const GET = route(async (req) => {
  const me = await requireAdmin(req);
  const [events, mfa] = await Promise.all([deps.security.events(), deps.security.mfa(me.id)]);
  return json({ events, twoStep: twoStepRequired(), backupCodesLeft: mfa.backupCodesLeft });
});

const ActionIn = z.object({ action: z.enum(["backup-codes", "reset"]), code: z.string().trim().min(6).max(10) });

/** New backup codes, or set two-step login up again (a new phone). Both need a current authenticator code. */
export const POST = route(async (req) => {
  const me = await requireAdmin(req);
  const parsed = ActionIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Enter the 6-digit code.");
  if (!(await deps.security.take([{ key: `code:${me.id}`, limit: 5, minutes: 15 }])))
    throw new HttpError(429, "Too many codes. Wait 15 minutes and try again.");
  if (!(await deps.security.useTotp(me.id, parsed.data.code))) throw new HttpError(400, "That code isn't right. Wait for the next one and try again.");
  if (parsed.data.action === "backup-codes") return json({ backupCodes: await deps.security.issueBackupCodes(me.id) });
  await deps.security.resetMfa(me.id);
  return json({ ok: true });
});
