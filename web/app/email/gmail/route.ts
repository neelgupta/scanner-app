import { z } from "zod";
import { exchangeGmailCode, revokeGmail } from "@/lib/email";
import { HttpError, deps, json, readJson, requireUser, route } from "@/lib/http";

/** web: the code came from the web panel's Google pop-up (My email → Account), not the app. */
const ConnectIn = z.object({ code: z.string().min(10).max(2000), web: z.boolean().optional() });

/** Connects the user's Gmail for sending template emails: a one-time code → a lasting (refresh) token. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  const parsed = ConnectIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Gmail sign-in failed. Try again.");
  let account;
  try {
    account = await exchangeGmailCode(parsed.data.code, parsed.data.web ? "postmessage" : "");
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  await deps.email.connectGmail(user.id, account.email, account.refreshToken);
  console.log(`${user.username} connected Gmail ${account.email} for template emails`);
  return json({ gmail: await deps.email.gmail(user.id) });
});

/** Stops sending from Gmail; unsent emails wait until it's connected again. */
export const DELETE = route(async (req) => {
  const user = await requireUser(req);
  const [row] = await deps.email.gmailToken(user.id);
  await deps.email.disconnectGmail(user.id);
  if (row) await revokeGmail(row.refresh_token);
  return json({ ok: true });
});
