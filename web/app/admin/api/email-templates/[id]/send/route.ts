import { z } from "zod";
import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";
import { checked, parse } from "@/lib/mailInput";
import { addressList } from "@/lib/mailTemplates";

type Ctx = { params: Promise<{ id: string }> };

const SendIn = z.object({
  usernames: z.array(z.string().min(1).max(100)).min(1, "Choose who to send it to.").max(1000, "Up to 1,000 people at a time."),
  cc: z.string().max(1000).nullish(),
  bcc: z.string().max(1000).nullish(),
});

/**
 * Send dialog: the template to the chosen users, one email each (through routeAndSend, so a routing rule can set
 * the mailbox and time). One failure doesn't stop the rest. Skipped: no valid email address.
 */
export const POST = route(async (req, ctx: Ctx) => {
  const { me } = await requirePerm(req, "email", "edit", { allUsers: true });
  const t = await deps.mailTemplates.get((await ctx.params).id);
  if (!t) throw new HttpError(404, "No such template.");
  const body = parse(SendIn, await readJson(req));
  // Not sent: the template's defaults. Sent (even empty): exactly that.
  const cc = body.cc === undefined ? t.defaultCc : checked(() => addressList(body.cc, "CC"));
  const bcc = body.bcc === undefined ? t.defaultBcc : checked(() => addressList(body.bcc, "BCC"));
  const result = { sent: 0, scheduled: 0, failed: 0, skipped: 0, errors: [] as { username: string; error: string }[] };
  for (const username of [...new Set(body.usernames)]) {
    const u = await deps.users.find(username);
    try {
      const r = u ? await deps.mailTriggers.sendTemplate(t, u, { cc, bcc, sentBy: me.username }) : null;
      if (!r) result.skipped++;
      else if (r.status === "scheduled") result.scheduled++;
      else result.sent++;
    } catch (e) {
      result.failed++;
      if (result.errors.length < 10) result.errors.push({ username, error: (e as Error).message });
    }
  }
  console.log(
    `admin ${me.username} sent email template ${t.name}: ${result.sent} sent, ${result.scheduled} scheduled, ${result.failed} failed, ${result.skipped} skipped`,
  );
  return json(result);
});
