/**
 * Roles and permissions for the web panel (/admin). A role gives, per page, View / Create / Edit / Delete, and for the
 * pages that show users' data (Dashboard, Cards, AI usage) whether that's only the person's own data or everyone's.
 *
 * Every account has a role: the one an admin picked, or else the default role ("User"). Admins (users.admin) are
 * super-admins: they can do everything, whatever their role.
 */
import { z } from "zod";
import type { Db, Row } from "./db";
import { iso, isDuplicate } from "./db";
import { FULL_ACCESS, type Permissions, cleanPermissions, toList } from "./permissions";

export { type Action, type ModuleKey, type Permissions, FULL_ACCESS, MODULES, can, cleanPermissions } from "./permissions";

export type Role = {
  id: string;
  name: string;
  description: string | null;
  permissions: Permissions;
  /** The role of every account that wasn't given another one. Can't be deleted. */
  isDefault: boolean;
  created: string;
  /** Accounts with this role (admins not counted); for the default role, also those with no role picked. */
  users: number;
};

function toRole(r: Row): Role {
  return {
    id: r.id,
    name: r.name,
    description: r.description ?? null,
    permissions: cleanPermissions(r.permissions),
    isDefault: !!r.is_default,
    created: iso(r.created),
    users: Number(r.users ?? 0),
  };
}

export class RoleError extends Error {}

/** A role as the Roles page sends it (permissions are cleaned by cleanPermissions). */
export const RoleIn = z.object({
  name: z.string().trim().min(1, "Give the role a name.").max(60, "Keep the name under 60 characters."),
  description: z.union([z.string().max(300, "Keep the description under 300 characters."), z.null()]).optional(),
  permissions: z.record(z.string(), z.unknown()),
});

export class RoleStore {
  constructor(private readonly db: Db) {}

  /** All roles with how many accounts have each; the default first, then by name. */
  async list(): Promise<Role[]> {
    const rows = await this.db.query(
      `select r.*, (select count(*) from users u where u.removed_at is null and not u.admin
           and (u.role_id = r.id or (r.is_default and (u.role_id is null or not exists (select 1 from roles x where x.id = u.role_id)))))::int as users
       from roles r order by r.is_default desc, lower(r.name)`,
    );
    return rows.map(toRole);
  }

  async get(id: string): Promise<Role | undefined> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
    const [r] = await this.db.query("select * from roles where id = $1", [id]);
    return r ? toRole(r) : undefined;
  }

  /** The role an account has: the one picked for it, or the default role. */
  async forUser(user: { roleId?: string }): Promise<Role | undefined> {
    const [r] = await this.db.query(
      `select * from roles where id = $1 or is_default order by (id = $1) desc nulls last limit 1`,
      [user.roleId ?? null],
    );
    return r ? toRole(r) : undefined;
  }

  /** What the account can do in the web panel. */
  async permissionsFor(user: { admin?: boolean; roleId?: string }): Promise<Permissions> {
    if (user.admin) return FULL_ACCESS;
    return (await this.forUser(user))?.permissions ?? {};
  }

  async create(v: { name: string; description?: string | null; permissions: unknown }): Promise<Role> {
    try {
      const [r] = await this.db.query(
        "insert into roles (name, description, permissions) values ($1, $2, $3) returning *",
        [v.name.trim(), v.description?.trim() || null, JSON.stringify(toList(cleanPermissions(v.permissions)))],
      );
      return toRole(r);
    } catch (e) {
      if (isDuplicate(e)) throw new RoleError(`There's already a role called "${v.name.trim()}".`);
      throw e;
    }
  }

  async update(id: string, v: { name?: string; description?: string | null; permissions?: unknown }): Promise<Role | undefined> {
    const sets: string[] = [];
    const params: unknown[] = [id];
    if (v.name !== undefined) {
      params.push(v.name.trim());
      sets.push(`name = $${params.length}`);
    }
    if (v.description !== undefined) {
      params.push(v.description?.trim() || null);
      sets.push(`description = $${params.length}`);
    }
    if (v.permissions !== undefined) {
      params.push(JSON.stringify(toList(cleanPermissions(v.permissions))));
      sets.push(`permissions = $${params.length}`);
    }
    if (!sets.length) return this.get(id);
    try {
      const [r] = await this.db.query(`update roles set ${sets.join(", ")} where id = $1 returning *`, params);
      return r ? toRole(r) : undefined;
    } catch (e) {
      if (isDuplicate(e)) throw new RoleError(`There's already a role called "${v.name?.trim()}".`);
      throw e;
    }
  }

  /** Deletes a role; its accounts go back to the default role. The default role can't be deleted. */
  async remove(id: string): Promise<boolean> {
    const role = await this.get(id);
    if (!role) return false;
    if (role.isDefault) throw new RoleError("The default role can't be deleted.");
    await this.db.tx(async (q) => {
      await q.query("update users set role_id = null where role_id = $1", [id]);
      await q.query("delete from roles where id = $1", [id]);
    });
    return true;
  }
}
