/**
 * Each user's events ("Saving to" in the app: the conference or expo new cards are saved under), most recently
 * used first, and the one new cards are saved under now ("current"; none: "No event"). Kept here so they survive a
 * reinstall and are the same on every phone. A card keeps its own event in its record (the Event column); this is
 * only the list to pick from and the choice.
 */
import { randomBytes } from "node:crypto";
import { responseRecord } from "./cardRecord";
import type { Db } from "./db";

export const MAX_EVENT_NAME = 200;

/** The most the list returns (the latest used). */
export const MAX_EVENTS = 100;

export const FIELD_TYPES = ["short", "long", "phone", "email", "website", "number"] as const;

/** One question on an event's visitor form. */
export type FormField = { label: string; type: (typeof FIELD_TYPES)[number]; required: boolean };

/** What a visitor sent: each question as it was asked, so later changes to the form don't mix answers up. */
export type Answer = { label: string; type: FormField["type"]; value: string };

export type EventForm = { name: string; formId: string; fields: FormField[]; responses: number };

export type Events = { events: string[]; current: string | null; forms: EventForm[] };

/** The most answers one form takes, so a public link can't fill the database. */
export const MAX_RESPONSES = 5000;

export class EventStore {
  constructor(private db: Db) {}

  /** Names, most recently used first, and the current one (always just used when chosen, so it's in the list). */
  async list(userId: string): Promise<Events> {
    const rows = await this.db.query<{ name: string; current: boolean }>(
      "select name, current from events where user_id = $1 order by last_used desc limit $2",
      [userId, MAX_EVENTS],
    );
    const forms = await this.db.query<EventForm>(
      `select e.name, e.form_id as "formId", e.fields,
         (select count(*)::int from event_responses r where r.form_id = e.form_id) as responses
       from events e where e.user_id = $1 and e.form_id is not null order by e.last_used desc limit $2`,
      [userId, MAX_EVENTS],
    );
    return { events: rows.map((r) => r.name), current: rows.find((r) => r.current)?.name ?? null, forms };
  }

  /** Sets the event's visitor form (adding the event if new). The link stays the same when the fields change. */
  async setForm(userId: string, name: string, fields: FormField[]): Promise<void> {
    await this.db.query(
      `insert into events (user_id, name, form_id, fields) values ($1, $2, $3, $4)
       on conflict (user_id, name) do update set last_used = now(), fields = excluded.fields,
         form_id = coalesce(events.form_id, excluded.form_id)`,
      [userId, name, randomBytes(9).toString("base64url"), JSON.stringify(fields)],
    );
  }

  /** The form behind a public link, with whose it is. */
  async form(formId: string): Promise<{ userId: string; username: string; name: string; fields: FormField[] } | undefined> {
    const [r] = await this.db.query(
      `select e.user_id as "userId", u.username, e.name, e.fields from events e
       join users u on u.id = e.user_id and u.removed_at is null where e.form_id = $1`,
      [formId],
    );
    return r as { userId: string; username: string; name: string; fields: FormField[] } | undefined;
  }

  /** Saves a visitor's answers. False once the form has all it takes. */
  async addResponse(userId: string, formId: string, answers: Answer[]): Promise<boolean> {
    const rows = await this.db.query(
      `insert into event_responses (user_id, form_id, answers)
       select $1, $2, $3 where (select count(*) from event_responses where form_id = $2) < $4 returning id`,
      [userId, formId, JSON.stringify(answers), MAX_RESPONSES],
    );
    return rows.length > 0;
  }

  /** What visitors sent for one of the user's events, newest first. */
  async responses(userId: string, name: string): Promise<{ id: string; created: string; answers: Answer[] }[]> {
    const rows = await this.db.query(
      `select r.id::text as id, r.created, r.answers from event_responses r join events e on e.form_id = r.form_id
       where e.user_id = $1 and e.name = $2 order by r.created desc, r.id desc limit 500`,
      [userId, name],
    );
    return rows.map((r) => ({ id: r.id, created: new Date(r.created).toISOString(), answers: r.answers as Answer[] }));
  }

  /**
   * Makes a contact (a saved card, not yet in the Google Sheet) of each of the user's responses that isn't one yet.
   * Claiming and saving are one transaction, so two requests at once can't make the same contact twice.
   */
  async makeContacts(userId: string): Promise<void> {
    await this.db.tx(async (q) => {
      const rows = await q.query<{ answers: Answer[]; created: string; name: string }>(
        `update event_responses r set carded = true from events e
         where r.user_id = $1 and not r.carded and e.form_id = r.form_id
         returning r.answers, r.created, e.name`,
        [userId],
      );
      for (const r of rows) {
        const at = new Date(r.created);
        await q.query("insert into cards (user_id, record, created, saved_at) values ($1, $2, $3, $3)", [
          userId,
          JSON.stringify(responseRecord(r.answers, r.name, at)),
          at.toISOString(),
        ]);
      }
    });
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
      const old = await q.query<{ current: boolean; form_id: string | null; fields: FormField[] | null }>(
        "delete from events where user_id = $1 and name = $2 returning current, form_id, fields",
        [userId, from],
      );
      if (!old.length) return;
      const { current, form_id, fields } = old[0];
      const [kept] = await q.query<{ form_id: string | null }>(
        `insert into events (user_id, name, current, form_id, fields) values ($1, $2, $3, $4, $5)
         on conflict (user_id, name) do update set last_used = now(), current = events.current or excluded.current,
           form_id = coalesce(events.form_id, excluded.form_id), fields = coalesce(events.fields, excluded.fields)
         returning form_id`,
        [userId, to, current, form_id, fields && JSON.stringify(fields)],
      );
      // Merged into an event with its own form: the answers come along.
      if (form_id && kept.form_id !== form_id)
        await q.query("update event_responses set form_id = $2 where form_id = $1", [form_id, kept.form_id]);
    });
  }

  /**
   * Takes an event out of the list (if it was the current one, new cards get "No event"). Cards keep their event.
   * Its visitor form and the answers go with it.
   */
  async remove(userId: string, name: string): Promise<void> {
    await this.db.tx(async (q) => {
      const [old] = await q.query<{ form_id: string | null }>(
        "delete from events where user_id = $1 and name = $2 returning form_id",
        [userId, name],
      );
      if (old?.form_id) await q.query("delete from event_responses where form_id = $1", [old.form_id]);
    });
  }
}
