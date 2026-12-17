import { config } from "@/lib/config";
import { HttpError, deps, json, publicOrigin, readJson, requirePerm, route } from "@/lib/http";
import { envSender, redirectUri } from "@/lib/mailAccounts";
import { SmtpAccountIn, parse } from "@/lib/mailInput";

export const dynamic = "force-dynamic";

/**
 * Email → Mail accounts: every mailbox (passwords and Google tokens are never included), whether web/.env has a
 * fallback mailbox, and what Connect Google Account needs.
 */
export const GET = route(async (req) => {
  await requirePerm(req, "email", "view", { allUsers: true });
  const env = envSender();
  return json({
    accounts: await deps.mailAccounts.list(),
    fallback: env ? { label: env.label, fromEmail: env.fromEmail } : null,
    google: { ready: !!(config.google.webClientId && config.google.clientSecret), redirectUri: redirectUri(publicOrigin(req)) },
  });
});

/** Adds an SMTP mailbox (Google ones are added with Connect Google Account). */
export const POST = route(async (req) => {
  const { me } = await requirePerm(req, "email", "create", { allUsers: true });
  const a = parse(SmtpAccountIn, await readJson(req));
  if (!a.smtpPass && a.smtpUser) throw new HttpError(400, "Enter the password for this SMTP user.");
  const account = await deps.mailAccounts.createSmtp(
    { ...a, fromName: a.fromName || null, smtpUser: a.smtpUser || null, smtpPass: a.smtpPass || null },
    me.username,
  );
  console.log(`admin ${me.username} added mail account ${account.label} (${account.fromEmail})`);
  return json({ account }, 201);
});
