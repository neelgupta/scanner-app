/**
 * Each user's events ("Saving to" in the app: the conference or expo new cards are saved under), most recently
 * used first, and the one new cards are saved under now ("current"; none: "No event"). Kept here so they survive a
 * reinstall and are the same on every phone. A card keeps its own event in its record (the Event column); this is
 * only the list to pick from and the choice.
 */
import type { Db } from "./db";

export const MAX_EVENT_NAME = 200;

/** The most the list returns (the latest used). */
export const MAX_EVENTS = 100;

export type Events = { events: string[]; current: string | null };

export class EventStore {
  constructor(private db: Db) {}

  /** Names, most recently used first, and the current one (always just used when chosen, so it's in the list). */
  async list(userId: string): Promise<Events> {
    const rows = await this.db.query<{ name: string; current: boolean }>(
      "select name, current from events where user_id = $1 order by last_used desc limit $2",
      [userId, MAX_EVENTS],
    );
    return { events: rows.map((r) => r.name), current: rows.find((r) => r.current)?.name ?? null };
  }

  /** Adds the event, or marks it as just used. */
  async use(userId: string, name: string): Promise<void> {
    await this.db.query(
      `insert into events (user_id, name) values ($1, $2)
       on conflict (user_id, name) do update set last_used = now()`,
      [userId, name],
    );
  }

  /** Makes the event the current one (adding it, or marking it as just used), or clears the choice (null). */
  async setCurrent(userId: string, name: string | null): Promise<void> {
    await this.db.tx(async (q) => {
      await q.query("update events set current = false where user_id = $1 and current", [userId]);
      if (name == null) return;
      await q.query(
        `insert into events (user_id, name, current) values ($1, $2, true)
         on conflict (user_id, name) do update set last_used = now(), current = true`,
        [userId, name],
      );
    });
  }

  /**
   * Renames an event. If the new name is already one of the user's events, the two become one. The current choice
   * follows the event. Cards keep the name they were saved with: the app renames them itself (Sheet and server).
   */
  async rename(userId: string, from: string, to: string): Promise<void> {
    if (from === to) return;
    await this.db.tx(async (q) => {
      const old = await q.query<{ current: boolean }>(
        "delete from events where user_id = $1 and name = $2 returning current",
        [userId, from],
      );
      if (!old.length) return;
      await q.query(
        `insert into events (user_id, name, current) values ($1, $2, $3)
         on conflict (user_id, name) do update set last_used = now(), current = events.current or excluded.current`,
        [userId, to, old[0].current],
      );
    });
  }

  /** Takes an event out of the list (if it was the current one, new cards get "No event"). Cards keep their event. */
  async remove(userId: string, name: string): Promise<void> {
    await this.db.query("delete from events where user_id = $1 and name = $2", [userId, name]);
  }
}
