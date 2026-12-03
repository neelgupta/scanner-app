/**
 * Every card a user saves in the app: its details (the same columns as their Google Sheet) and photos.
 * Kept whether or not they've connected Google Drive; `drive` says whether it's in their Sheet yet.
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
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const validCardId = (id: string) => UUID.test(id);

const COLS = `id, created, updated, record, front is not null as has_front, back is not null as has_back, drive, synced_at, deleted_at`;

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
  };
}

export class CardStore {
  constructor(private readonly db: Db) {}

  async create(userId: string, record: Card["record"], front?: Buffer, back?: Buffer): Promise<Card> {
    const [r] = await this.db.query(
      `insert into cards (user_id, record, front, back) values ($1, $2, $3, $4) returning ${COLS}`,
      [userId, JSON.stringify(record), front ?? null, back ?? null],
    );
    return toCard(r);
  }

  /** The user's cards (not deleted), newest first; optionally only synced or not synced ones. */
  async list(userId: string, opts: { drive?: DriveStatus; limit?: number } = {}): Promise<Card[]> {
    const params: unknown[] = [userId];
    let where = "user_id = $1 and deleted_at is null";
    if (opts.drive) {
      params.push(opts.drive);
      where += ` and drive = $${params.length}`;
    }
    params.push(Math.min(opts.limit ?? 5000, 5000));
    const rows = await this.db.query(`select ${COLS} from cards where ${where} order by created desc limit $${params.length}`, params);
    return rows.map(toCard);
  }

  /** For the admin panel: newest first, deleted ones too. */
  async listAll(userId: string, opts: { drive?: DriveStatus; limit?: number } = {}): Promise<Card[]> {
    const params: unknown[] = [userId];
    let where = "user_id = $1";
    if (opts.drive) {
      params.push(opts.drive);
      where += ` and drive = $${params.length}`;
    }
    params.push(Math.min(opts.limit ?? 200, 1000));
    const rows = await this.db.query(`select ${COLS} from cards where ${where} order by created desc limit $${params.length}`, params);
    return rows.map(toCard);
  }

  async counts(userId: string): Promise<{ total: number; synced: number; notSynced: number; deleted: number }> {
    const [r] = await this.db.query(
      `select count(*) filter (where deleted_at is null)::int as total,
         count(*) filter (where deleted_at is null and drive = 'synced')::int as synced,
         count(*) filter (where deleted_at is null and drive = 'not_synced')::int as not_synced,
         count(*) filter (where deleted_at is not null)::int as deleted
       from cards where user_id = $1`,
      [userId],
    );
    return { total: r.total, synced: r.synced, notSynced: r.not_synced, deleted: r.deleted };
  }

  async photo(userId: string, id: string, side: "front" | "back"): Promise<Buffer | undefined> {
    const col = side === "back" ? "back" : "front";
    const [r] = await this.db.query(`select ${col} as image from cards where id = $1 and user_id = $2 and deleted_at is null`, [id, userId]);
    return r?.image ? Buffer.from(r.image) : undefined;
  }

  /** Admin: a card's photo whoever it belongs to. */
  async photoAny(id: string, side: "front" | "back"): Promise<Buffer | undefined> {
    const col = side === "back" ? "back" : "front";
    const [r] = await this.db.query(`select ${col} as image from cards where id = $1`, [id]);
    return r?.image ? Buffer.from(r.image) : undefined;
  }

  /** Changes some columns (merged into the record) and/or the drive status. Returns the card, or undefined if not found. */
  async update(
    userId: string,
    id: string,
    changes: { record?: Card["record"]; drive?: DriveStatus },
  ): Promise<Card | undefined> {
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
