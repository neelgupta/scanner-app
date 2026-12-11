/**
 * Every card scanned (POST /scan stores it straight away) and saved in the app: its details (the same columns as the
 * user's Google Sheet) and photos. Kept whether or not they've connected Google Drive; `drive` says whether it's in
 * their Sheet yet. `savedAt` is null for a card that was only scanned: older apps save to the Sheet themselves, so
 * their cards stay "scanned"; with this app version it means the user didn't save it.
 */
import { z } from "zod";
import { type Db, type Row, iso } from "./db";

/** Column → text (or null): the same columns as the user's Google Sheet. */
export const RecordIn = z.record(z.string().max(100), z.string().max(20_000).nullable());

export type DriveStatus = "synced" | "not_synced";

export type Card = {
  id: string;
  created: string;
  updated: string;
  /** Column → value, as in the user's Google Sheet ("Name", "Contact1", "Status", …). */
  record: Record<string, string | null>;
  hasFront: boolean;
  hasBack: boolean;
  drive: DriveStatus;
  syncedAt: string | null;
  deletedAt: string | null;
  savedAt: string | null;
};

/** A card in the admin panel's list of all users' cards. */
export type AdminCard = Card & { username: string; name: string | null };

export type AdminCardQuery = {
  q?: string;
  user?: string;
  /** Only this account's cards (someone with a role sees only their own). */
  userId?: string;
  /** Local dates (YYYY-MM-DD) of the card's Date column. */
  from?: string;
  to?: string;
  /** saved: saved in the app; scanned: only scanned; removed: deleted by the user in the app. */
  kind?: "saved" | "scanned" | "removed";
  drive?: DriveStatus;
  limit?: number;
  offset?: number;
};

/** Columns searched by the admin's search box. */
const SEARCHED = [
  "Name",
  "Business",
  "Designation",
  "Email1",
  "Email2",
  "Contact1",
  "Contact2",
  "Contact3",
  "City",
  "Event",
  "Tags",
  "Conversation Note",
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const validCardId = (id: string) => UUID.test(id);

/** The columns for a Card, from table alias `t`. */
const cols = (t = "cards") =>
  `${t}.id, ${t}.created, ${t}.updated, ${t}.record, ${t}.front is not null as has_front, ${t}.back is not null as has_back,
   ${t}.drive, ${t}.synced_at, ${t}.deleted_at, ${t}.saved_at`;
const COLS = cols();

function toCard(r: Row): Card {
  return {
    id: r.id,
    created: iso(r.created),
    updated: iso(r.updated),
    record: r.record ?? {},
    hasFront: !!r.has_front,
    hasBack: !!r.has_back,
    drive: r.drive,
    syncedAt: r.synced_at ? iso(r.synced_at) : null,
    deletedAt: r.deleted_at ? iso(r.deleted_at) : null,
    savedAt: r.saved_at ? iso(r.saved_at) : null,
  };
}

export class CardStore {
  constructor(private readonly db: Db) {}

  /** A new card: saved in the app (`saved`), or just scanned (POST /scan). */
  async create(userId: string, record: Card["record"], front?: Buffer, back?: Buffer, saved = true): Promise<Card> {
    const [r] = await this.db.query(
      `insert into cards (user_id, record, front, back, saved_at)
       values ($1, $2, $3, $4, case when $5::boolean then now() end) returning ${COLS}`,
      [userId, JSON.stringify(record), front ?? null, back ?? null, saved],
    );
    return toCard(r);
  }

  /**
   * The user saved a card they scanned: its record becomes what the app saved (tags, note, event, edits) and it's
   * marked saved. Returns undefined if there's no such scan of theirs (the app's copy is created instead then).
   */
  async confirm(userId: string, scanId: string, record: Card["record"], front?: Buffer, back?: Buffer): Promise<Card | undefined> {
    const [r] = await this.db.query(
      `update cards set record = record || $3::jsonb, saved_at = now(), updated = now(),
         front = coalesce($4, front), back = coalesce($5, back)
       where id = $1 and user_id = $2 and saved_at is null and deleted_at is null returning ${COLS}`,
      [scanId, userId, JSON.stringify(record), front ?? null, back ?? null],
    );
    return r ? toCard(r) : undefined;
  }

  /** The user's saved cards (not deleted), newest first; optionally only synced or not synced ones. */
  async list(userId: string, opts: { drive?: DriveStatus; limit?: number } = {}): Promise<Card[]> {
    const params: unknown[] = [userId];
    let where = "user_id = $1 and deleted_at is null and saved_at is not null";
    if (opts.drive) {
      params.push(opts.drive);
      where += ` and drive = $${params.length}`;
    }
    params.push(Math.min(opts.limit ?? 5000, 5000));
    const rows = await this.db.query(`select ${COLS} from cards where ${where} order by created desc limit $${params.length}`, params);
    return rows.map(toCard);
  }

  /** For the admin panel: newest first, scanned-only and removed ones too. */
  async listAll(userId: string, opts: { drive?: DriveStatus; limit?: number } = {}): Promise<Card[]> {
    const params: unknown[] = [userId];
    let where = "user_id = $1";
    if (opts.drive) {
      params.push(opts.drive);
      where += ` and drive = $${params.length} and saved_at is not null`;
    }
    params.push(Math.min(opts.limit ?? 200, 1000));
    const rows = await this.db.query(`select ${COLS} from cards where ${where} order by created desc limit $${params.length}`, params);
    return rows.map(toCard);
  }

  async counts(userId: string): Promise<{ total: number; synced: number; notSynced: number; deleted: number; scanned: number }> {
    const [r] = await this.db.query(
      `select count(*) filter (where deleted_at is null and saved_at is not null)::int as total,
         count(*) filter (where deleted_at is null and saved_at is not null and drive = 'synced')::int as synced,
         count(*) filter (where deleted_at is null and saved_at is not null and drive = 'not_synced')::int as not_synced,
         count(*) filter (where deleted_at is not null)::int as removed,
         count(*) filter (where deleted_at is null and saved_at is null)::int as scanned
       from cards where user_id = $1`,
      [userId],
    );
    return { total: r.total, synced: r.synced, notSynced: r.not_synced, deleted: r.removed, scanned: r.scanned };
  }

  /** Admin: all users' cards, newest first, with search and filters. */
  async search(query: AdminCardQuery): Promise<{ cards: AdminCard[]; total: number }> {
    const params: unknown[] = [];
    const where: string[] = [];
    const add = (sql: (p: string) => string, value: unknown) => {
      params.push(value);
      where.push(sql(`$${params.length}`));
    };
    if (query.user) add((p) => `u.username = ${p}`, query.user);
    if (query.userId) add((p) => `c.user_id = ${p}`, query.userId);
    if (query.from) add((p) => `left(c.record->>'Date', 10) >= ${p}`, query.from);
    if (query.to) add((p) => `left(c.record->>'Date', 10) <= ${p}`, query.to);
    if (query.drive) add((p) => `c.drive = ${p} and c.saved_at is not null`, query.drive);
    if (query.kind === "saved") where.push("c.saved_at is not null and c.deleted_at is null");
    if (query.kind === "scanned") where.push("c.saved_at is null and c.deleted_at is null");
    if (query.kind === "removed") where.push("c.deleted_at is not null");
    if (query.q?.trim()) {
      const like = `%${query.q.trim().replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      add((p) => `(${SEARCHED.map((col) => `c.record->>'${col}' ilike ${p}`).join(" or ")} or u.username ilike ${p} or u.name ilike ${p})`, like);
    }
    const w = where.length ? `where ${where.join(" and ")}` : "";
    const from = "from cards c join users u on u.id = c.user_id";
    const [{ total }] = await this.db.query<{ total: number }>(`select count(*)::int as total ${from} ${w}`, params);
    const limit = Math.min(Math.max(query.limit ?? 100, 1), 5000);
    const offset = Math.max(query.offset ?? 0, 0);
    const rows = await this.db.query(
      `select ${cols("c")}, u.username, u.name ${from} ${w} order by c.created desc limit ${limit} offset ${offset}`,
      params,
    );
    return { total, cards: rows.map((r) => ({ ...toCard(r), username: r.username, name: r.name ?? null })) };
  }

  /** Admin: one card, whoever it belongs to. */
  /** One of the user's cards (not deleted). */
  async get(userId: string, id: string): Promise<Card | undefined> {
    const [r] = await this.db.query(`select ${COLS} from cards where id = $1 and user_id = $2 and deleted_at is null`, [id, userId]);
    return r ? toCard(r) : undefined;
  }

  async getAny(id: string, userId?: string): Promise<AdminCard | undefined> {
    const [r] = await this.db.query(
      `select ${cols("c")}, u.username, u.name from cards c join users u on u.id = c.user_id where c.id = $1 ${userId ? "and c.user_id = $2" : ""}`,
      userId ? [id, userId] : [id],
    );
    return r ? { ...toCard(r), username: r.username, name: r.name ?? null } : undefined;
  }

  /** Admin: totals over all users, or over one account's cards. */
  async summary(userId?: string): Promise<{ saved: number; scanned: number; removed: number; notSynced: number; users: number; today: number }> {
    const [r] = await this.db.query(
      `select count(*) filter (where saved_at is not null and deleted_at is null)::int as saved,
         count(*) filter (where saved_at is null and deleted_at is null)::int as scanned,
         count(*) filter (where deleted_at is not null)::int as removed,
         count(*) filter (where saved_at is not null and deleted_at is null and drive = 'not_synced')::int as not_synced,
         count(distinct user_id)::int as users,
         count(*) filter (where created >= now() - interval '24 hours')::int as today
       from cards ${userId ? "where user_id = $1" : ""}`,
      userId ? [userId] : [],
    );
    return { saved: r.saved, scanned: r.scanned, removed: r.removed, notSynced: r.not_synced, users: r.users, today: r.today };
  }

  async photo(userId: string, id: string, side: "front" | "back"): Promise<Buffer | undefined> {
    const col = side === "back" ? "back" : "front";
    const [r] = await this.db.query(`select ${col} as image from cards where id = $1 and user_id = $2 and deleted_at is null`, [id, userId]);
    return r?.image ? Buffer.from(r.image) : undefined;
  }

  /** Admin: a card's photo whoever it belongs to. */
  async photoAny(id: string, side: "front" | "back", userId?: string): Promise<Buffer | undefined> {
    const col = side === "back" ? "back" : "front";
    const [r] = await this.db.query(`select ${col} as image from cards where id = $1 ${userId ? "and user_id = $2" : ""}`, userId ? [id, userId] : [id]);
    return r?.image ? Buffer.from(r.image) : undefined;
  }

  /** Changes some columns (merged into the record) and/or the drive status. Returns the card, or undefined if not found. */
  async update(userId: string, id: string, changes: { record?: Card["record"]; drive?: DriveStatus }): Promise<Card | undefined> {
    const [r] = await this.db.query(
      `update cards set
         record = case when $3::jsonb is null then record else record || $3::jsonb end,
         drive = coalesce($4, drive),
         synced_at = case when $4 = 'synced' then now() when $4 = 'not_synced' then null else synced_at end,
         updated = now()
       where id = $1 and user_id = $2 and deleted_at is null returning ${COLS}`,
      [id, userId, changes.record ? JSON.stringify(changes.record) : null, changes.drive ?? null],
    );
    return r ? toCard(r) : undefined;
  }

  /** Hides the card from the user (it stays in the database). */
  async remove(userId: string, id: string): Promise<boolean> {
    const rows = await this.db.query(
      "update cards set deleted_at = now() where id = $1 and user_id = $2 and deleted_at is null returning id",
      [id, userId],
    );
    return rows.length > 0;
  }
}
