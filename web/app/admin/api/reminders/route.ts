import { ReminderSettingsError, DEFAULT_REMINDER_DAYS } from "@/lib/reminderSettings";
import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Settings → Reminders: the days the automatic plan-ending and come-back reminders go out. */
export const GET = route(async (req) => {
  await requirePerm(req, "settings", "view");
  return json({ ...(await deps.reminders.get()), defaults: DEFAULT_REMINDER_DAYS });
});

export const PUT = route(async (req) => {
  const { me } = await requirePerm(req, "settings", "edit");
  const body = (await readJson(req)) as { expiring?: unknown; away?: unknown };
  try {
    const v = await deps.reminders.save({ expiring: body.expiring, away: body.away });
    console.log(`admin ${me.username} set reminder days: plan ending ${v.expiring.join(",")}; come back ${v.away.join(",")}`);
    return json({ ...v, defaults: DEFAULT_REMINDER_DAYS });
  } catch (e) {
    if (e instanceof ReminderSettingsError) throw new HttpError(400, e.message);
    throw e;
  }
});
