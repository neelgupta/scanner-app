/**
 * App user accounts: created by the admin, by `npm run seed` (admin), or by signing up in the app.
 * Stored in PostgreSQL (users table) with scrypt-hashed passwords.
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { type Db, type Row, iso, isDuplicate, isoOrUndef } from "./db";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export type UserRecord = {
  username: string;
  name?: string;
  salt: string;
  hash: string;
  created: string;
  /** Signed up in the app (self-registered users; admin-created ones may not have these). */
  email?: string;
  phone?: string;
  /** Can use the admin panel (/admin). */
  admin?: boolean;
  /** When the password was last set; logins from before then are signed out. */
  passwordChanged?: string;
};
export type PublicUser = Pick<UserRecord, "username" | "name" | "created" | "admin" | "email" | "phone">;

export const normalizeUsername = (u: string) => u.trim().toLowerCase();

export function validUsername(u: string): boolean {
  return /^[a-z0-9][a-z0-9._@+-]{1,63}$/.test(u);
}

/** Indian mobile numbers: 10 digits, optionally with +91 / 0 in front. Stored as +91XXXXXXXXXX. */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[\s()-]/g, "");
  const m = /^(?:\+?91|0)?([6-9]\d{9})$/.exec(digits);
  if (m) return `+91${m[1]}`;
  return /^\+[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

async function hashPassword(password: string, salt: Buffer): Promise<Buffer> {
  return scrypt(password, salt, 32);
}

/** Readable, unambiguous password like "k7mq-4vtp-x9rh" (no 0/o/1/l). */
export function generatePassword(): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(12);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
  return [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8, 12)].map((g) => g.join("")).join("-");
}

function toUser(r: Row): UserRecord {
  return {
    username: r.username,
    ...(r.name != null ? { name: r.name } : {}),
    salt: r.salt,
    hash: r.hash,
    created: iso(r.created),
    ...(r.email != null ? { email: r.email } : {}),
    ...(r.phone != null ? { phone: r.phone } : {}),
    ...(r.admin ? { admin: true } : {}),
    ...(r.password_changed != null ? { passwordChanged: isoOrUndef(r.password_changed) } : {}),
  };
}

export class UserStore {
  constructor(private readonly db: Db) {}

  async list(): Promise<PublicUser[]> {
    const rows = await this.db.query("select username, name, created, admin, email, phone from users order by created, username");
    return rows.map((r) => {
      const { username, name, created, admin, email, phone } = toUser({ ...r, salt: "", hash: "" });
      return { username, name, created, admin: !!admin, email, phone };
    });
  }

  /** Looked up on every request, so removed users are locked out immediately. */
  async find(username: string): Promise<UserRecord | undefined> {
    const [r] = await this.db.query("select * from users where username = $1", [normalizeUsername(username)]);
    return r ? toUser(r) : undefined;
  }

  /** Returns the user if the password matches, else null. Takes the same time either way. */
  async verify(username: string, password: string): Promise<UserRecord | null> {
    const user = await this.find(username);
    const salt = user ? Buffer.from(user.salt, "base64") : randomBytes(16);
    const hash = await hashPassword(password, salt);
    if (!user) return null;
    const expected = Buffer.from(user.hash, "base64");
    return expected.length === hash.length && timingSafeEqual(expected, hash) ? user : null;
  }

  /** Creates the user, or resets their password if they exist. Returns the new password. */
  async setPassword(
    username: string,
    opts: { name?: string; password?: string; create: boolean; admin?: boolean; email?: string; phone?: string },
  ): Promise<string> {
    const u = normalizeUsername(username);
    if (!validUsername(u)) throw new Error("Username must be 2–64 characters: letters, numbers, . _ @ -");
    const password = opts.password ?? generatePassword();
    if (password.length < 8) throw new Error("Password must be at least 8 characters.");
    const salt = randomBytes(16);
    const hash = (await hashPassword(password, salt)).toString("base64");

    if (opts.create) {
      try {
        await this.db.query(
          "insert into users (username, name, email, phone, admin, salt, hash) values ($1, $2, $3, $4, $5, $6, $7)",
          [u, opts.name ?? null, opts.email ?? null, opts.phone ?? null, !!opts.admin, salt.toString("base64"), hash],
        );
      } catch (e) {
        if (isDuplicate(e)) throw new Error(`User "${u}" already exists. Use reset-password instead.`);
        throw e;
      }
    } else {
      const updated = await this.db.query(
        "update users set salt = $2, hash = $3, password_changed = now(), name = coalesce($4, name) where username = $1 returning username",
        [u, salt.toString("base64"), hash, opts.name || null],
      );
      if (!updated.length) throw new Error(`No user "${u}".`);
    }
    return password;
  }

  /** Changes the display name (null or "" clears it) and/or admin flag. */
  async update(username: string, changes: { name?: string | null; admin?: boolean }): Promise<boolean> {
    const sets: string[] = [];
    const params: unknown[] = [normalizeUsername(username)];
    if (changes.name !== undefined) {
      params.push(changes.name?.trim() || null);
      sets.push(`name = $${params.length}`);
    }
    if (changes.admin !== undefined) {
      params.push(changes.admin);
      sets.push(`admin = $${params.length}`);
    }
    if (!sets.length) return !!(await this.find(username));
    const rows = await this.db.query(`update users set ${sets.join(", ")} where username = $1 returning username`, params);
    return rows.length > 0;
  }

  async remove(username: string): Promise<boolean> {
    const rows = await this.db.query("delete from users where username = $1 returning username", [normalizeUsername(username)]);
    return rows.length > 0;
  }
}
