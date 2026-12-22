/**
 * When the automatic reminders go out, set in the admin panel (Settings → Reminders): how many days before a plan ends
 * ("Plan ending soon": push + email) and how many days after someone's last visit ("Come back": push + email).
 * Kept in the settings table (key 'reminder_days'); the mail worker reads them (cached for a minute).
 */
import type { Db } from "./db";

export type ReminderDays = {
  /** Days before the plan's end: 7, 5, 3, 1 means a reminder at each of them. */
  expiring: number[];
  /** Days since the user last opened the app. */
  away: number[];
};

export const DEFAULT_REMINDER_DAYS: ReminderDays = { expiring: [7, 5, 3, 1], away: [1, 3, 7] };
export const MAX_REMINDER_DAY = 60;
const MAX_STAGES = 8;

export class ReminderSettingsError extends Error {}

/** Whole days from 1 to 60, each once, smallest first. */
export function cleanDays(input: unknown, label: string): number[] {
  if (!Array.isArray(input)) throw new ReminderSettingsError(`${label}: enter days like 7, 5, 3, 1.`);
  const days = [...new Set(input.map(Number))].sort((a, b) => a - b);
  if (!days.length) throw new ReminderSettingsError(`${label}: enter at least one day.`);
  if (days.length > MAX_STAGES) throw new ReminderSettingsError(`${label}: at most ${MAX_STAGES} days.`);
  if (days.some((d) => !Number.isInteger(d) || d < 1 || d > MAX_REMINDER_DAY))
    throw new ReminderSettingsError(`${label}: days are whole numbers from 1 to ${MAX_REMINDER_DAY}.`);
  return days;
}

export class ReminderSettings {
  private cache: { at: number; value: ReminderDays } | null = null;
  constructor(private readonly db: Db) {}

  async get(): Promise<ReminderDays> {
    if (this.cache && Date.now() - this.cache.at < 60_000) return this.cache.value;
    const [r] = await this.db.query("select value from settings where key = 'reminder_days'");
    const v = (r?.value ?? {}) as Partial<ReminderDays>;
    const value = {
      expiring: v.expiring?.length ? v.expiring : DEFAULT_REMINDER_DAYS.expiring,
      away: v.away?.length ? v.away : DEFAULT_REMINDER_DAYS.away,
    };
    this.cache = { at: Date.now(), value };
    return value;
  }

  async save(input: { expiring: unknown; away: unknown }): Promise<ReminderDays> {
    const value = { expiring: cleanDays(input.expiring, "Plan ending soon"), away: cleanDays(input.away, "Come back") };
    await this.db.query(
      "insert into settings (key, value) values ('reminder_days', $1::jsonb) on conflict (key) do update set value = excluded.value",
      [JSON.stringify(value)],
    );
    this.cache = { at: Date.now(), value };
    return value;
  }
}
