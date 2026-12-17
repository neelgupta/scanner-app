import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";
import { GoogleAccountIn, SmtpAccountIn, parse } from "@/lib/mailInput";

type Ctx = { params: Promise<{ id: string }> };

async function target(ctx: Ctx) {
  const a = await deps.mailAccounts.get((await ctx.params).id);
  if (!a) throw new HttpError(404, "No such mail account.");
  return a;
}

/** Edits a mailbox. SMTP: a blank password keeps the stored one. Google: only the label. */
export const PUT = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "email", "edit", { allUsers: true });
  const current = await target(ctx);
  const body = await readJson(req);
  const account =
    current.authType === "oauth_google"
      ? await deps.mailAccounts.update(current.id, parse(GoogleAccountIn, body))
      : await (async () => {
          const a = parse(SmtpAccountIn, body);
          if (a.smtpUser && !a.smtpPass && !current.hasPassword) throw new HttpError(400, "Enter the password for this SMTP user.");
          return deps.mailAccounts.update(current.id, { ...a, fromName: a.fromName || null, smtpUser: a.smtpUser || null, smtpPass: a.smtpPass || null });
        })();
  console.log(`admin ${me.username} edited mail account ${current.label}`);
  return json({ account });
});

/** Deletes a mailbox. Routing rules that used it fall back to the rotation; past logs keep its name. */
export const DELETE = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "email", "delete", { allUsers: true });
  const a = await target(ctx);
  await deps.mailAccounts.delete(a.id);
  console.log(`admin ${me.username} deleted mail account ${a.label} (${a.fromEmail})`);
  return json({ ok: true });
});
