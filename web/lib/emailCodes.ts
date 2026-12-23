/**
 * 6-digit codes sent by email: to prove an address at sign-up, and to set a new password. One code per purpose and
 * address (a new one replaces it), kept only as an HMAC, good for 10 minutes and 5 tries.
 */
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { Db } from "./db";

export type CodePurpose = "signup" | "password";
const MINUTES = 10;

export class EmailCodes {
  constructor(private readonly db: Db) {}

  private hash(code: string, secret: string) {
    return createHmac("sha256", `${secret}|email-code`).update(code).digest("hex");
  }

  async create(purpose: CodePurpose, email: string, secret: string): Promise<string> {
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    await this.db.query("delete from email_codes where expires_at < now()");
    await this.db.query(
      `insert into email_codes (purpose, email, code_hash, expires_at) values ($1, $2, $3, now() + make_interval(mins => $4))
       on conflict (purpose, email) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0`,
      [purpose, email.toLowerCase(), this.hash(code, secret), MINUTES],
    );
    return code;
  }

  /** True if this is the code. Every call counts as a try. It stays until `use`, so a later error doesn't waste it. */
  async check(purpose: CodePurpose, email: string, code: string, secret: string): Promise<boolean> {
    const [r] = await this.db.query(
      `update email_codes set attempts = attempts + 1
       where purpose = $1 and email = $2 and expires_at > now() and attempts < 5 returning code_hash`,
      [purpose, email.toLowerCase()],
    );
    return !!r && timingSafeEqual(Buffer.from(r.code_hash), Buffer.from(this.hash(code.replace(/\s/g, ""), secret)));
  }

  async use(purpose: CodePurpose, email: string) {
    await this.db.query("delete from email_codes where purpose = $1 and email = $2", [purpose, email.toLowerCase()]);
  }
}
