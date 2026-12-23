/** Login protection in PostgreSQL: failed-try limits, the login log and two-step login. */
import type { Db } from "./db";
import { decrypt, encrypt } from "./secrets";
import { hashBackupCode, newBackupCodes, totpStep } from "./totp";

/** At most `limit` tries under `key` within `minutes`. */
export type Rule = { key: string; limit: number; minutes: number };
export type LoginEvent = { at: string; username: string; ip: string; ok: boolean; reason: string };
export type Mfa = { secret: string | null; enabled: boolean; backupCodesLeft: number };

export class SecurityStore {
  constructor(private readonly db: Db) {}

  // ---------- Limits ----------

  /**
   * Counts this try under every rule. Returns the ids to forgive if it turns out fine, or null if a rule is full (the
   * try then isn't counted, so waiting is enough). Counted before the password is checked, so that many tries sent
   * at the same moment can't all get through.
   */
  async take(rules: Rule[]): Promise<string[] | null> {
    await this.db.query("delete from login_attempts where at < now() - interval '1 day'");
    const ids: string[] = [];
    for (const r of rules) {
      const [row] = await this.db.query("insert into login_attempts (key) values ($1) returning id", [r.key]);
      ids.push(String(row.id));
      const [{ n }] = await this.db.query<{ n: number }>(
        "select count(*)::int as n from login_attempts where key = $1 and at > now() - make_interval(mins => $2)",
        [r.key, r.minutes],
      );
      if (n > r.limit) {
        await this.forgive(ids);
        return null;
      }
    }
    return ids;
  }

  async forgive(ids: string[]) {
    await this.db.query("delete from login_attempts where id = any($1::bigint[])", [ids]);
  }

  async clear(key: string) {
    await this.db.query("delete from login_attempts where key = $1", [key]);
  }

  // ---------- Log ----------

  async log(e: Omit<LoginEvent, "at">) {
    await this.db.query("delete from login_events where at < now() - interval '90 days'");
    await this.db.query("insert into login_events (username, ip, ok, reason) values ($1, $2, $3, $4)", [
      e.username.slice(0, 100),
      e.ip.slice(0, 64),
      e.ok,
      e.reason,
    ]);
  }

  async events(limit = 50): Promise<LoginEvent[]> {
    const rows = await this.db.query("select at, username, ip, ok, reason from login_events order by id desc limit $1", [limit]);
    return rows.map((r) => ({ at: new Date(r.at).toISOString(), username: r.username, ip: r.ip, ok: r.ok, reason: r.reason }));
  }

  async recentFailures(username: string, minutes: number): Promise<number> {
    const [{ n }] = await this.db.query<{ n: number }>(
      "select count(*)::int as n from login_events where username = $1 and not ok and at > now() - make_interval(mins => $2)",
      [username, minutes],
    );
    return n;
  }

  // ---------- Two-step login (keyed by the user's permanent id) ----------

  async mfa(userId: string): Promise<Mfa> {
    const [r] = await this.db.query("select secret, enabled, backup_codes from user_mfa where user_id = $1", [userId]);
    return r ? { secret: decrypt(r.secret), enabled: r.enabled, backupCodesLeft: r.backup_codes.length } : { secret: null, enabled: false, backupCodesLeft: 0 };
  }

  /** Keeps a secret that isn't in use yet: it takes effect once a code from it is entered. */
  async startMfa(userId: string, secret: string) {
    await this.db.query(
      `insert into user_mfa (user_id, secret) values ($1, $2)
       on conflict (user_id) do update set secret = excluded.secret, backup_codes = '[]', last_step = 0 where not user_mfa.enabled`,
      [userId, encrypt(secret)],
    );
  }

  /** True if the authenticator code is right and not used before. */
  async useTotp(userId: string, code: string): Promise<boolean> {
    const { secret } = await this.mfa(userId);
    const step = secret ? totpStep(secret, code.replace(/\s/g, "")) : null;
    if (step === null) return false;
    const rows = await this.db.query("update user_mfa set last_step = $2 where user_id = $1 and last_step < $2 returning user_id", [userId, step]);
    return rows.length > 0;
  }

  /** True if it's an unused backup code; it's used up then. */
  async useBackupCode(userId: string, code: string): Promise<boolean> {
    const rows = await this.db.query(
      `update user_mfa set backup_codes = backup_codes - $2::text
       where user_id = $1 and enabled and jsonb_exists(backup_codes, $2) returning user_id`,
      [userId, hashBackupCode(code)],
    );
    return rows.length > 0;
  }

  /** Turns two-step login on (or keeps it on) with a fresh set of backup codes, which are shown only now. */
  async issueBackupCodes(userId: string): Promise<string[]> {
    const codes = newBackupCodes();
    await this.db.query("update user_mfa set enabled = true, backup_codes = $2::jsonb where user_id = $1", [
      userId,
      JSON.stringify(codes.map(hashBackupCode)),
    ]);
    return codes;
  }

  /** The next login sets it up again (new phone, or lost). */
  async resetMfa(userId: string) {
    await this.db.query("delete from user_mfa where user_id = $1", [userId]);
  }
}
