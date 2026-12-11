/**
 * Ask Nitya chats, kept so they're still there after closing the app or on another phone: each question and
 * Nitya's answer, by user and card. Questions that failed aren't kept.
 */
import type { AskOut, Source } from "./askCard";
import type { Db } from "./db";

export type NityaMessage = {
  role: "user" | "nitya";
  text: string;
  sources: Source[];
  searched: string[];
  offTopic: boolean;
  at: string;
};

/** The most a chat returns (the latest). */
export const MAX_CHAT_MESSAGES = 200;

type Row = { role: "user" | "nitya"; text: string; sources: Source[]; searched: string[]; off_topic: boolean; created: Date };

export class NityaChatStore {
  constructor(private db: Db) {}

  /** The chat about one card, oldest first. */
  async list(userId: string, cardKey: string): Promise<NityaMessage[]> {
    const rows = await this.db.query<Row>(
      `select * from (
         select role, text, sources, searched, off_topic, created, id from nitya_messages
         where user_id = $1 and card_key = $2 order by id desc limit $3
       ) m order by id`,
      [userId, cardKey, MAX_CHAT_MESSAGES],
    );
    return rows.map((r) => ({
      role: r.role,
      text: r.text,
      sources: r.sources ?? [],
      searched: r.searched ?? [],
      offTopic: r.off_topic,
      at: new Date(r.created).toISOString(),
    }));
  }

  /** Keeps a question and its answer, together. */
  async add(userId: string, cardKey: string, question: string, reply: AskOut): Promise<void> {
    await this.db.tx(async (q) => {
      await q.query("insert into nitya_messages (user_id, card_key, role, text) values ($1, $2, 'user', $3)", [userId, cardKey, question]);
      await q.query(
        `insert into nitya_messages (user_id, card_key, role, text, sources, searched, off_topic)
         values ($1, $2, 'nitya', $3, $4, $5, $6)`,
        [userId, cardKey, reply.answer, JSON.stringify(reply.sources), JSON.stringify(reply.searched), reply.offTopic],
      );
    });
  }

  /** Clears the chat about one card. */
  async clear(userId: string, cardKey: string): Promise<void> {
    await this.db.query("delete from nitya_messages where user_id = $1 and card_key = $2", [userId, cardKey]);
  }
}
