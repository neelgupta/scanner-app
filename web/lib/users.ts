/**
 * App user accounts, created by the admin (no sign-up). Stored as JSON with scrypt-hashed passwords.
 * Locally: web/users.json. On Cloud Run: a Secret Manager secret mounted as a file.
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export type UserRecord = {
  username: string;
  name?: string;
  salt: string;
  hash: string;
  created: string;
  /** Can use the admin panel (/admin). */
  admin?: boolean;
  /** When the password was last set; logins from before then are signed out. */
  passwordChanged?: string;
};
export type PublicUser = Pick<UserRecord, "username" | "name" | "created" | "admin">;
type UsersFile = { users: UserRecord[] };

export const normalizeUsername = (u: string) => u.trim().toLowerCase();

export function validUsername(u: string): boolean {
  return /^[a-z0-9][a-z0-9._@-]{1,63}$/.test(u);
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

export class UserStore {
  constructor(private readonly file: string) {}

  /** Re-read on every call so removed users are locked out immediately and new ones work without restart. */
  private read(): UsersFile {
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8")) as UsersFile;
      return { users: Array.isArray(data.users) ? data.users : [] };
    } catch {
      return { users: [] };
    }
  }

  private write(data: UsersFile): void {
    fs.writeFileSync(this.file, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  }

  list(): PublicUser[] {
    return this.read().users.map(({ username, name, created, admin }) => ({ username, name, created, admin: !!admin }));
  }

  find(username: string): UserRecord | undefined {
    const u = normalizeUsername(username);
    return this.read().users.find((x) => x.username === u);
  }

  /** Returns the user if the password matches, else null. Takes the same time either way. */
  async verify(username: string, password: string): Promise<UserRecord | null> {
    const user = this.find(username);
    const salt = user ? Buffer.from(user.salt, "base64") : randomBytes(16);
    const hash = await hashPassword(password, salt);
    if (!user) return null;
    const expected = Buffer.from(user.hash, "base64");
    return expected.length === hash.length && timingSafeEqual(expected, hash) ? user : null;
  }

  /** Creates the user, or resets their password if they exist. Returns the new password. */
  async setPassword(
    username: string,
    opts: { name?: string; password?: string; create: boolean; admin?: boolean },
  ): Promise<string> {
    const u = normalizeUsername(username);
    if (!validUsername(u)) throw new Error("Username must be 2–64 characters: letters, numbers, . _ @ -");
    const data = this.read();
    const existing = data.users.find((x) => x.username === u);
    if (opts.create && existing) throw new Error(`User "${u}" already exists. Use reset-password instead.`);
    if (!opts.create && !existing) throw new Error(`No user "${u}".`);

    const password = opts.password ?? generatePassword();
    if (password.length < 8) throw new Error("Password must be at least 8 characters.");
    const salt = randomBytes(16);
    const hash = (await hashPassword(password, salt)).toString("base64");
    const now = new Date().toISOString();
    if (existing) {
      Object.assign(existing, { salt: salt.toString("base64"), hash, passwordChanged: now }, opts.name ? { name: opts.name } : {});
    } else {
      data.users.push({
        username: u,
        name: opts.name,
        salt: salt.toString("base64"),
        hash,
        created: now,
        ...(opts.admin ? { admin: true } : {}),
      });
    }
    this.write(data);
    return password;
  }

  /** Changes the display name and/or admin flag. */
  update(username: string, changes: { name?: string | null; admin?: boolean }): boolean {
    const u = normalizeUsername(username);
    const data = this.read();
    const user = data.users.find((x) => x.username === u);
    if (!user) return false;
    if (changes.name !== undefined) {
      const n = changes.name?.trim();
      if (n) user.name = n;
      else delete user.name;
    }
    if (changes.admin !== undefined) {
      if (changes.admin) user.admin = true;
      else delete user.admin;
    }
    this.write(data);
    return true;
  }

  remove(username: string): boolean {
    const u = normalizeUsername(username);
    const data = this.read();
    const before = data.users.length;
    data.users = data.users.filter((x) => x.username !== u);
    if (data.users.length === before) return false;
    this.write(data);
    return true;
  }
}
