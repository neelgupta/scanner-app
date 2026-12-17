/**
 * Ask Nitya's research about a card, kept so opening it again shows it at once (and costs nothing): one per user and
 * card, replaced when the user asks Nitya to research again.
 */
import type { AskOut, Research } from "./askCard";
import type { Db } from "./db";

export class NityaResearchStore {
  constructor(private db: Db) {}

  async get(userId: string, cardKey: string): Promise<Research | null> {
    const [r] = await this.db.query<{ business: AskOut; person: AskOut | null; created: Date }>(
      "select business, person, created from nitya_research where user_id = $1 and card_key = $2",
      [userId, cardKey],
    );
    return r ? { business: r.business, person: r.person, at: new Date(r.created).toISOString() } : null;
  }

  async put(userId: string, cardKey: string, r: Research): Promise<void> {
    await this.db.query(
      `insert into nitya_research (user_id, card_key, business, person, created) values ($1, $2, $3, $4, $5)
       on conflict (user_id, card_key) do update set business = $3, person = $4, created = $5`,
      [userId, cardKey, JSON.stringify(r.business), r.person ? JSON.stringify(r.person) : null, r.at],
    );
  }
}
