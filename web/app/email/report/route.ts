import { deps, json, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** A time zone name the database knows, else India's. */
function zone(tz: string | null): string {
  if (!tz || tz.length > 64) return "Asia/Kolkata";
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return "Asia/Kolkata";
  }
}

/**
 * Email templates → Clicks report: everything together (overall: totals, the last 14 days in ?tz, top buttons, the
 * latest clicks), then per template: emails sent and how often each button was clicked, and by whom.
 */
export const GET = route(async (req) => {
  const user = await requireUser(req);
  const tz = zone(new URL(req.url).searchParams.get("tz"));
  const [overall, templates] = await Promise.all([deps.email.overallReport(user.id, tz), deps.email.clickReport(user.id)]);
  return json({ overall, templates });
});
