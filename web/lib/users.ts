/**
 * App user accounts: created by the admin, by `npm run seed` (admin), or by signing up in the app.
 * Stored in PostgreSQL (users table) with scrypt-hashed passwords.
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { type Db, type Row, iso, isDuplicate, isoOrUndef } from "./db";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export type UserRecord = {
  /** Permanent id: never reused, unlike a username after the user is removed. */
  id: string;
  username: string;
  name?: string;
  salt: string;
  hash: string;
  created: string;
  /** Signed up in the app (self-registered users; admin-created ones may not have these). */
  email?: string;
  phone?: string;
  /** The email was proved: by a code, by Google, or an admin entered it. */
  emailVerified?: boolean;
  /** Can use the admin panel (/admin). */
  admin?: boolean;
  /** The web panel role an admin picked (lib/roles.ts); none: the default role. */
  roleId?: string;
  /** When the password was last set; logins from before then are signed out. */
  passwordChanged?: string;
  /** The username was made from the email (email-only or Google sign-up). */
  usernameAuto?: boolean;
  /** The username picked later, in Complete your profile: another way to log in. */
  loginName?: string;
  /** The linked Google account ("Continue with Google"). */
  googleSub?: string;
  /** Set when the admin removed the user (soft delete), or the user deleted their account. */
  removedAt?: string;
  /** The user deleted their own account from the app (their data is erased; it can't be restored). */
  deletedByUser?: boolean;
};

/** What deleting one's own account erased and kept, for the log. */
export type ErasedAccount = { cards: number; gmailToken: string | null };
export type PublicUser = Pick<UserRecord, "username" | "name" | "created" | "admin" | "roleId" | "email" | "phone"> & {
  /** When the profile photo last changed (ms), or null without one. */
  photoV: number | null;
  /** When the user was removed, or null for an active user. */
  removedAt: string | null;
  /** The user deleted their own account (from the app): their data is gone and they can't be restored. */
  deletedByUser: boolean;
};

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
    id: r.id,
    username: r.username,
    ...(r.name != null ? { name: r.name } : {}),
    salt: r.salt,
    hash: r.hash,
    created: iso(r.created),
    ...(r.email != null ? { email: r.email } : {}),
    ...(r.phone != null ? { phone: r.phone } : {}),
    ...(r.email_verified_at != null ? { emailVerified: true } : {}),
    ...(r.admin ? { admin: true } : {}),
    ...(r.role_id != null ? { roleId: r.role_id } : {}),
    ...(r.password_changed != null ? { passwordChanged: isoOrUndef(r.password_changed) } : {}),
    ...(r.google_sub != null ? { googleSub: r.google_sub } : {}),
    ...(r.username_auto ? { usernameAuto: true } : {}),
    ...(r.login_name != null ? { loginName: r.login_name } : {}),
    ...(r.removed_at != null ? { removedAt: iso(r.removed_at) } : {}),
    ...(r.self_deleted_at != null ? { deletedByUser: true } : {}),
  };
}

export class UserStore {
  constructor(private readonly db: Db) {}

  async list(): Promise<PublicUser[]> {
    const rows = await this.db.query(
      `select u.username, u.name, u.created, u.admin, u.role_id, coalesce(u.email, u.removed_email) as email, u.phone, u.removed_at,
         u.self_deleted_at, p.updated as photo_updated
       from users u left join user_photos p using (username) order by u.created, u.username`,
    );
    return rows.map((r) => {
      const { username, name, created, admin, roleId, email, phone } = toUser({ ...r, salt: "", hash: "" });
      const photoV = r.photo_updated ? new Date(r.photo_updated).getTime() : null;
      return {
        username,
        name,
        created,
        admin: !!admin,
        roleId,
        email,
        phone,
        photoV,
        removedAt: r.removed_at ? iso(r.removed_at) : null,
        deletedByUser: r.self_deleted_at != null,
      };
    });
  }

  /** The account with this email (any case), if there is one. */
  async findByEmail(email: string): Promise<UserRecord | undefined> {
    const [r] = await this.db.query("select * from users where lower(email) = lower($1) and removed_at is null limit 1", [email.trim()]);
    return r ? toUser(r) : undefined;
  }

  /** The account linked to this Google account, if any. */
  async findByGoogle(sub: string): Promise<UserRecord | undefined> {
    const [r] = await this.db.query("select * from users where google_sub = $1 and removed_at is null", [sub]);
    return r ? toUser(r) : undefined;
  }

  /** Links a Google account to the user (and fills in the email if they had none). */
  async linkGoogle(username: string, sub: string, email: string) {
    await this.db.query("update users set google_sub = $2, email = coalesce(email, $3), email_verified_at = coalesce(email_verified_at, now()) where username = $1", [
      normalizeUsername(username),
      sub,
      email,
    ]);
  }

  /** The active user with this picked login name. */
  async findByLoginName(name: string): Promise<UserRecord | undefined> {
    const [r] = await this.db.query("select * from users where login_name = $1 and removed_at is null", [normalizeUsername(name)]);
    return r ? toUser(r) : undefined;
  }

  /** The active user someone means when logging in: by username, picked login name or email. */
  async findByLogin(login: string): Promise<UserRecord | undefined> {
    return (
      (await this.find(login)) ??
      (await this.findByLoginName(login)) ??
      (login.includes("@") ? await this.findByEmail(login) : undefined)
    );
  }

  /** True if someone has this as their username or login name (removed users' names stay reserved). */
  async nameTaken(name: string, except?: string): Promise<boolean> {
    const n = normalizeUsername(name);
    const rows = await this.db.query("select username from users where username = $1 or login_name = $1", [n]);
    return rows.some((r) => r.username !== except);
  }

  /** The login name the user picked. False if someone else has it. */
  async setLoginName(username: string, name: string): Promise<boolean> {
    if (await this.nameTaken(name, username)) return false;
    try {
      await this.db.query("update users set login_name = $2 where username = $1", [username, normalizeUsername(name)]);
    } catch (e) {
      if (isDuplicate(e)) return false;
      throw e;
    }
    return true;
  }

  async markUsernameAuto(username: string) {
    await this.db.query("update users set username_auto = true where username = $1", [normalizeUsername(username)]);
  }

  /** A free username made from an email: "asha.patel@gmail.com" → "asha.patel", or "asha.patel2" if taken. */
  async freeUsername(email: string): Promise<string> {
    let base = email.split("@")[0].toLowerCase().replace(/[^a-z0-9._-]/g, "").replace(/^[^a-z0-9]+/, "").slice(0, 40);
    if (base.length < 2) base = `user${base}`;
    for (let n = 1; n < 1000; n++) {
      const name = n === 1 ? base : `${base}${n}`;
      if (validUsername(name) && !(await this.nameTaken(name))) return name; // removed users' names stay reserved
    }
    return `${base}${Date.now() % 100000}`;
  }

  /** True if another account (not `except`) already uses this email. */
  async emailTaken(email: string, except?: string): Promise<boolean> {
    const u = await this.findByEmail(email);
    return !!u && u.username !== (except ? normalizeUsername(except) : undefined);
  }

  /** An active user. Looked up on every request, so removed users are locked out immediately. */
  async find(username: string): Promise<UserRecord | undefined> {
    const [r] = await this.db.query("select * from users where username = $1 and removed_at is null", [normalizeUsername(username)]);
    return r ? toUser(r) : undefined;
  }

  /** Any user, removed ones too (the admin panel, and checking a username is free). */
  async findAny(username: string): Promise<UserRecord | undefined> {
    const [r] = await this.db.query("select * from users where username = $1", [normalizeUsername(username)]);
    return r ? toUser(r) : undefined;
  }

  /** Returns the user if the password matches, else null. Takes the same time either way. Accepts the email too. */
  async verify(username: string, password: string): Promise<UserRecord | null> {
    const user = await this.findByLogin(username);
    const salt = user ? Buffer.from(user.salt, "base64") : randomBytes(16);
    const hash = await hashPassword(password, salt);
    if (!user) return null;
    const expected = Buffer.from(user.hash, "base64");
    return expected.length === hash.length && timingSafeEqual(expected, hash) ? user : null;
  }

  async markEmailVerified(username: string) {
    await this.db.query("update users set email_verified_at = coalesce(email_verified_at, now()) where username = $1", [normalizeUsername(username)]);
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

  /** Changes the full name, email or mobile (null or "" clears it), the admin flag and/or the role (null: default). */
  async update(
    username: string,
    changes: { name?: string | null; email?: string | null; phone?: string | null; admin?: boolean; roleId?: string | null },
  ): Promise<boolean> {
    const sets: string[] = [];
    const params: unknown[] = [normalizeUsername(username)];
    for (const col of ["name", "email", "phone"] as const) {
      if (changes[col] === undefined) continue;
      params.push(changes[col]?.trim() || null);
      sets.push(`${col} = $${params.length}`);
      // Only admins change emails, and they vouch for a new one.
      if (col === "email")
        sets.push(`email_verified_at = case when lower(coalesce(email, '')) = lower($${params.length}::text) then email_verified_at else now() end`);
    }
    if (changes.admin !== undefined) {
      params.push(changes.admin);
      sets.push(`admin = $${params.length}`);
    }
    if (changes.roleId !== undefined) {
      params.push(changes.roleId);
      sets.push(`role_id = $${params.length}`);
    }
    if (!sets.length) return !!(await this.find(username));
    const rows = await this.db.query(`update users set ${sets.join(", ")} where username = $1 returning username`, params);
    return rows.length > 0;
  }

  // ---------- Profile photo ----------

  /** Saves the (already shrunk) photo; returns its version for the link. */
  async setPhoto(username: string, jpeg: Buffer): Promise<number> {
    const [r] = await this.db.query(
      `insert into user_photos (username, image, updated) values ($1, $2, now())
       on conflict (username) do update set image = excluded.image, updated = now() returning updated`,
      [normalizeUsername(username), jpeg],
    );
    return new Date(r.updated).getTime();
  }

  /** Takes the photo off the account. */
  async clearPhoto(username: string) {
    await this.db.query("DELETE FROM user_photos WHERE username = $1", [normalizeUsername(username)]);
  }

  /** The photo and its version, if the user has one. */
  async photo(username: string): Promise<{ image: Buffer; v: number } | undefined> {
    const [r] = await this.db.query("select image, updated from user_photos where username = $1", [normalizeUsername(username)]);
    return r ? { image: Buffer.from(r.image), v: new Date(r.updated).getTime() } : undefined;
  }

  /**
   * Removes the user: a soft delete. They're signed out and can't log in, but their data stays (usage, AI calls,
   * plan, payments, photo) and they can be restored. The username stays reserved; the email and Google account are
   * freed so the person can sign up again.
   */
  async remove(username: string): Promise<boolean> {
    const rows = await this.db.query(
      `update users set removed_at = now(), google_sub = null, email = null,
         removed_email = coalesce(email, removed_email)
       where username = $1 and removed_at is null returning username`,
      [normalizeUsername(username)],
    );
    return rows.length > 0;
  }

  /**
   * The user deletes their own account (from the app). Everything personal is erased: cards and their photos, email
   * templates and files, the Gmail connection, emails waiting to send, events, Ask Nitya chats and research, their
   * location and profile photo, and their name, email, phone and password. Kept, as the law needs (tax) or with
   * nothing personal in it: payments and their GST invoices, plan, usage counts and AI cost records. The username
   * stays reserved and the account can't be restored. Returns the Gmail token to revoke at Google, or null if the
   * account doesn't exist (or is already removed).
   */
  async eraseOwnAccount(username: string): Promise<ErasedAccount | null> {
    return this.db.tx(async (q) => {
      const [u] = await q.query("select id, username from users where username = $1 and removed_at is null for update", [normalizeUsername(username)]);
      if (!u) return null;
      const [gmail] = await q.query("delete from gmail_accounts where user_id = $1 returning refresh_token", [u.id]);
      const cards = await q.query("delete from cards where user_id = $1 returning id", [u.id]);
      await q.query("delete from email_outbox where user_id = $1", [u.id]); // clicks go with them
      await q.query("delete from email_templates where user_id = $1", [u.id]); // attachments go with them
      await q.query("delete from events where user_id = $1", [u.id]);
      await q.query("delete from event_responses where user_id = $1", [u.id]);
      await q.query("delete from network where user_id = $1", [u.id]);
      await q.query("delete from nitya_messages where user_id = $1", [u.id]);
      await q.query("delete from nitya_research where user_id = $1", [u.id]);
      await q.query("delete from user_photos where username = $1", [u.username]);
      // System emails: nothing more goes to them; the log keeps that an email was sent, not to whom or what.
      await q.query("delete from mail_scheduled where username = $1 and status = 'pending'", [u.username]);
      await q.query("update mail_logs set to_email = 'deleted account', resend_payload = null, has_resend_payload = false where username = $1", [
        u.username,
      ]);
      await q.query(
        `update users set name = null, email = null, phone = null, login_name = null, removed_email = null, google_sub = null, role_id = null,
           salt = $2, hash = $3, password_changed = now(), removed_at = now(), self_deleted_at = now()
         where id = $1`,
        [u.id, randomBytes(16).toString("hex"), randomBytes(32).toString("hex")],
      );
      return { cards: cards.length, gmailToken: gmail?.refresh_token ?? null };
    });
  }

  /** Brings a removed user back (their old email too, unless someone else uses it now). */
  async restore(username: string): Promise<boolean> {
    const rows = await this.db.query(
      `update users u set removed_at = null,
         email = case when exists (select 1 from users o where lower(o.email) = lower(u.removed_email) and o.username <> u.username)
                      then null else u.removed_email end
       where username = $1 and removed_at is not null and self_deleted_at is null returning username`,
      [normalizeUsername(username)],
    );
    return rows.length > 0;
  }
}
