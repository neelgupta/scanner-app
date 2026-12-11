/**
 * Roles (RBAC): named sets of admin-panel permissions, made on the Roles page. Each user has at most one role
 * (users.role_id); deleting a role takes it off its users, who then can't open the panel. See lib/permissions.ts.
 */
import { type Db, type Row, iso, isDuplicate } from "./db";
import { type Permission, cleanPermissions } from "./permissions";

export type Role = {
  id: string;
  name: string;
  description: string | null;
  permissions: Permission[];
  /** Active (not removed) users with this role. */
  members: number;
  createdBy: string | null;
  created: string;
  updated: string;
};

export type RoleInput = { name: string; description?: string | null; permissions: readonly string[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class RoleNameTaken extends Error {
  constructor(name: string) {
    super(`There is already a role called "${name}".`);
  }
}

function toRole(r: Row): Role {
  return {
    id: r.id,
    name: r.name,
    description: r.description ?? null,
    permissions: cleanPermissions(r.permissions),
    members: Number(r.members ?? 0),
    createdBy: r.created_by ?? null,
    created: iso(r.created),
    updated: iso(r.updated),
  };
}

const SELECT = `select r.*, (select count(*) from users u where u.role_id = r.id and u.removed_at is null and not u.admin) as members
  from roles r`;

export class RoleStore {
  constructor(private readonly db: Db) {}

  async list(): Promise<Role[]> {
    return (await this.db.query(`${SELECT} order by lower(r.name)`)).map(toRole);
  }

  async get(id: string): Promise<Role | undefined> {
    if (!UUID.test(id)) return undefined;
    const [r] = await this.db.query(`${SELECT} where r.id = $1`, [id]);
    return r ? toRole(r) : undefined;
  }

  async create(input: RoleInput, by: string): Promise<Role> {
    try {
      const [r] = await this.db.query(
        "insert into roles (name, description, permissions, created_by) values ($1, $2, $3, $4) returning id",
        [input.name.trim(), input.description?.trim() || null, JSON.stringify(cleanPermissions(input.permissions)), by],
      );
      return (await this.get(r.id))!;
    } catch (e) {
      if (isDuplicate(e)) throw new RoleNameTaken(input.name.trim());
      throw e;
    }
  }

  async update(id: string, input: RoleInput): Promise<Role | undefined> {
    if (!UUID.test(id)) return undefined;
    try {
      const rows = await this.db.query(
        "update roles set name = $2, description = $3, permissions = $4, updated = now() where id = $1 returning id",
        [id, input.name.trim(), input.description?.trim() || null, JSON.stringify(cleanPermissions(input.permissions))],
      );
      return rows.length ? this.get(id) : undefined;
    } catch (e) {
      if (isDuplicate(e)) throw new RoleNameTaken(input.name.trim());
      throw e;
    }
  }

  /** Deletes the role; its users keep their accounts but lose the role (the foreign key sets role_id to null). */
  async remove(id: string): Promise<boolean> {
    if (!UUID.test(id)) return false;
    return (await this.db.query("delete from roles where id = $1 returning id", [id])).length > 0;
  }
}
