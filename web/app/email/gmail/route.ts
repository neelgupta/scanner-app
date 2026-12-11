import { z } from "zod";
import { exchangeGmailCode, revokeGmail } from "@/lib/email";
import { HttpError, deps, json, readJson, requireUser, route } from "@/lib/http";

const ConnectIn = z.object({ code: z.string().min(10).max(2000) });

/** Connects the user's Gmail for sending template emails: the app's one-time code → a lasting (refresh) token. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  const parsed = ConnectIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Gmail sign-in failed. Try again.");
  let account;
  try {
    account = await exchangeGmailCode(parsed.data.code);
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  await deps.email.connectGmail(user.id, account.email, account.refreshToken);
  console.log(`${user.username} connected Gmail ${account.email} for template emails`);
  return json({ gmail: await deps.email.gmail(user.id) });
});

/** Disconnects the sending account (Gmail or SMTP); unsent emails wait until one is connected again. */
export const DELETE = route(async (req) => {
  const user = await requireUser(req);
  const [row] = await deps.email.gmailToken(user.id);
  await deps.email.disconnectGmail(user.id);
  if (row?.kind !== "smtp" && row?.refresh_token) await revokeGmail(row.refresh_token);
  return json({ ok: true });
});
