"use client";

/**
 * Roles page (RBAC): named sets of permissions for this panel. Give one to a user on the Users page (Change role) and
 * they can open exactly what it allows; changing a role applies to its users at once. Admins have every permission
 * and need no role. Someone without every permission can only make or change roles within what they have.
 */
import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { ALL_PERMISSIONS, PERMISSION_GROUPS, ROLE_PERMISSIONS, type Permission, holdsAll, permissionsOf } from "@/lib/permissions";

/** The areas a role can include (the Users group is for admins only). */
const ROLE_GROUPS = PERMISSION_GROUPS.filter((g) => !("adminOnly" in g && g.adminOnly));
import { type AdminRole, Expired, api, timeAgo, useAdmin } from "./client";
import { Dialog, type DialogSpec } from "./Dialog";
import { Drawer } from "./Drawer";
import { ICON, Svg } from "./emailClient";
import { RowMenu } from "./RowMenu";

export default function RolesView() {
  const { me, onExpired } = useAdmin();
  const [roles, setRoles] = useState<AdminRole[] | null>(null);
  const [admins, setAdmins] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminRole | "new" | null>(null);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);

  const act = useCallback(
    async (fn: () => Promise<void>) => {
      setError(null);
      try {
        await fn();
      } catch (e) {
        if (e instanceof Expired) onExpired(e.message);
        else setError((e as Error).message);
      }
    },
    [onExpired],
  );
  const load = useCallback(
    () =>
      act(async () => {
        const r = await api<{ roles: AdminRole[]; admins: number }>("GET", "/admin/api/roles");
        setRoles(r.roles);
        setAdmins(r.admins);
      }),
    [act],
  );
  useEffect(() => {
    load();
  }, [load]);

  const remove = (r: AdminRole) =>
    setDialog({
      title: `Delete the ${r.name} role?`,
      message:
        r.members > 0
          ? `${r.members} ${r.members === 1 ? "user has" : "users have"} this role. They stay app users, but can't open this panel until you give them another role.`
          : "No one has this role.",
      confirmLabel: "Delete role",
      danger: true,
      onConfirm: async () => {
        await act(async () => {
          await api("DELETE", `/admin/api/roles/${r.id}`);
          await load();
        });
      },
    });

  return (
    <section>
      <div className="head">
        <div>
          <h1>Roles</h1>
          <p className="muted">What each person can see and do in this panel. Give a role to a user on the Users page.</p>
        </div>
        <button className="primary btn-icon" onClick={() => setEditing("new")}>
          <Svg d={ICON.plus} /> New role
        </button>
      </div>
      {error && <p className="error">{error}</p>}

      {editing && (
        <Drawer title={editing === "new" ? "New role" : `Edit ${editing.name}`} onClose={() => setEditing(null)}>
          <RoleForm
            role={editing === "new" ? null : editing}
            onCancel={() => setEditing(null)}
            onSaved={async () => {
              setEditing(null);
              await load();
            }}
          />
        </Drawer>
      )}

      <div className="card list">
        <table className="roles">
          <thead>
            <tr>
              <th>Role</th>
              <th>Permissions</th>
              <th className="num">Users</th>
              <th>Updated</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Admin</strong> <span className="badge admin">BUILT IN</span>
                <div className="name">Made with npm run seed. Can't be changed.</div>
              </td>
              <td>
                <span className="muted">All {ALL_PERMISSIONS.length} permissions</span>
              </td>
              <td className="num">{admins}</td>
              <td>—</td>
              <td />
            </tr>
            {roles?.map((r) => {
              // A role with permissions you don't have can only be changed by someone who has them.
              const mine = holdsAll(me, r.permissions);
              return (
                <tr key={r.id}>
                  <td>
                    <strong>{r.name}</strong>
                    {r.description && <div className="name">{r.description}</div>}
                  </td>
                  <td>
                    <PermissionSummary permissions={r.permissions} />
                  </td>
                  <td className="num">
                    {r.members > 0 ? <Link href={`/admin/users?role=${r.id}`}>{r.members}</Link> : <span className="muted">0</span>}
                  </td>
                  <td title={new Date(r.updated).toLocaleString()}>{timeAgo(r.updated)}</td>
                  <td className="menu-cell">
                    {mine ? (
                      <RowMenu
                        label={`Actions for ${r.name}`}
                        items={[
                          { label: "Edit", onSelect: () => setEditing(r) },
                          { label: "Delete role", onSelect: () => remove(r), danger: true },
                        ]}
                      />
                    ) : (
                      <span className="badge grey" title="It has permissions you don't have.">
                        LOCKED
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
            {roles && roles.length === 0 && (
              <tr>
                <td colSpan={5} className="empty-row">
                  No roles yet. Make one to let app users into this panel.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="muted small">Changes apply straight away: the next page each user opens follows their new role.</p>
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </section>
  );
}

/** "Users: see, add, edit · Cards" in short: each area with how many of its permissions the role has. */
function PermissionSummary({ permissions }: { permissions: Permission[] }) {
  if (!permissions.length) return <span className="muted">None (can't open the panel)</span>;
  const has = new Set<string>(permissions);
  return (
    <div className="perm-chips">
      {ROLE_GROUPS.map((g) => {
        const n = g.items.filter((i) => has.has(i.key)).length;
        if (!n) return null;
        const titles = g.items.filter((i) => has.has(i.key)).map((i) => i.label);
        return (
          <span key={g.label} className="badge" title={titles.join("\n")}>
            {g.label}
            {g.items.length > 1 && ` ${n}/${g.items.length}`}
          </span>
        );
      })}
    </div>
  );
}

function RoleForm({ role, onCancel, onSaved }: { role: AdminRole | null; onCancel: () => void; onSaved: () => void }) {
  const { me, onExpired } = useAdmin();
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [picked, setPicked] = useState<Set<Permission>>(new Set(role?.permissions ?? []));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Only permissions you have yourself can be given.
  const mine = new Set(permissionsOf(me));

  const toggle = (p: Permission, on: boolean) =>
    setPicked((s) => {
      const next = new Set(s);
      if (on) next.add(p);
      else next.delete(p);
      return next;
    });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Give the role a name.");
    setBusy(true);
    try {
      const body = { name: name.trim(), description: description.trim() || null, permissions: ROLE_PERMISSIONS.filter((p) => picked.has(p)) };
      if (role) await api("PATCH", `/admin/api/roles/${role.id}`, body);
      else await api("POST", "/admin/api/roles", body);
      onSaved();
    } catch (err) {
      if (err instanceof Expired) onExpired(err.message);
      else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <div className="drawer-body">
        {role && role.members > 0 && (
          <p className="muted">
            {role.members} {role.members === 1 ? "user has" : "users have"} this role. Changes apply to them straight away.
          </p>
        )}
        <label>
          Role name
          <input required maxLength={40} autoFocus placeholder="e.g. Support" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Description (optional)
          <input maxLength={200} placeholder="What people with this role do" value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>

        <h3 className="perm-title">Permissions</h3>
        <p className="hint">
          People with a role see only their own scans, cards and AI usage. The Users page and other people&apos;s accounts are for admins.
        </p>
        {ROLE_GROUPS.map((g) => {
          const keys = g.items.map((i) => i.key as Permission).filter((k) => mine.has(k));
          const all = keys.length > 0 && keys.every((k) => picked.has(k));
          return (
            <fieldset key={g.label} className="perm-group">
              <legend>
                {g.label}
                {g.items.length > 1 && keys.length > 0 && (
                  <button type="button" className="link" onClick={() => keys.forEach((k) => toggle(k, !all))}>
                    {all ? "Clear" : "Select all"}
                  </button>
                )}
              </legend>
              {g.items.map((i) => {
                const allowed = mine.has(i.key);
                return (
                  <label key={i.key} className={allowed ? "perm-item" : "perm-item disabled"} title={allowed ? undefined : "You don't have this permission, so you can't give it."}>
                    <input type="checkbox" checked={picked.has(i.key)} disabled={!allowed} onChange={(e) => toggle(i.key, e.target.checked)} />
                    <span>
                      {i.label}
                      <small>{i.hint}</small>
                    </span>
                  </label>
                );
              })}
            </fieldset>
          );
        })}
        {picked.size === 0 && <p className="hint">With no permissions, people with this role can't open the panel.</p>}
        {error && <p className="error">{error}</p>}
      </div>
      <footer className="drawer-foot">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="primary" type="submit" disabled={busy}>
          {role ? "Save role" : "Create role"}
        </button>
      </footer>
    </form>
  );
}
