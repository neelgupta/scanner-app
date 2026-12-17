"use client";

/**
 * Roles page: the roles accounts can have in this panel, and for each, per page, View / Create / Edit / Delete and
 * (on the pages with users' data) whether it sees only the person's own data or everyone's. See lib/permissions.ts.
 */
import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { Action, ModuleKey, Permission, Permissions } from "@/lib/permissions";
import { Expired, api, can, fmtDate, useAdmin } from "./client";
import { Dialog, type DialogSpec } from "./Dialog";
import { Drawer } from "./Drawer";
import { ICON, Svg } from "./emailClient";
import { type MenuItem, RowMenu } from "./RowMenu";

type Role = {
  id: string;
  name: string;
  description: string | null;
  permissions: Permissions;
  isDefault: boolean;
  created: string;
  users: number;
};
type Module = { key: ModuleKey; label: string; actions: Action[]; scoped: boolean };

const ACTIONS: { key: Action; label: string }[] = [
  { key: "view", label: "View" },
  { key: "create", label: "Create" },
  { key: "edit", label: "Edit" },
  { key: "delete", label: "Delete" },
];

/** "Cards (all users) · Users (view, create)": a short line of what the role allows. */
function summary(p: Permissions, modules: Module[]): string {
  const parts = modules.flatMap((m) => {
    const perm = p[m.key];
    if (!perm?.view) return [];
    const acts = m.actions.filter((a) => a !== "view" && perm[a]);
    const extra = [...(m.scoped ? [perm.scope === "all" ? "all users" : "own data"] : []), ...acts];
    return [extra.length ? `${m.label} (${extra.join(", ")})` : m.label];
  });
  return parts.length ? parts.join(" · ") : "No pages";
}

export default function RolesView() {
  const { me, onExpired } = useAdmin();
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [modules, setModules] = useState<Module[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Role | "new" | null>(null);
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
        const r = await api<{ roles: Role[]; modules: Module[] }>("GET", "/admin/api/roles");
        setRoles(r.roles);
        setModules(r.modules);
      }),
    [act],
  );
  useEffect(() => {
    load();
  }, [load]);

  const remove = (r: Role) =>
    setDialog({
      title: `Delete the ${r.name} role?`,
      message: r.users
        ? `${r.users} ${r.users === 1 ? "account has" : "accounts have"} this role. They go back to the default role.`
        : "No account has this role.",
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
          <p className="muted">
            What each account can open and change in this panel. Admins can always do everything. Give a user a role on the{" "}
            {can(me, "users") ? <Link href="/admin/users">Users</Link> : "Users"} page.
          </p>
        </div>
        {can(me, "roles", "create") && (
          <button className="primary btn-icon" onClick={() => setEditing("new")}>
            <Svg d={ICON.plus} /> Add role
          </button>
        )}
      </div>

      {error && <p className="error">{error}</p>}
      {!roles && !error && <p className="center">Loading…</p>}

      {roles && (
        <div className="card list">
          <table className="roles">
            <thead>
              <tr>
                <th>Role</th>
                <th>Can do</th>
                <th className="num">Accounts</th>
                <th>Created</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {roles.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.name}</strong>
                    {r.isDefault && <span className="badge">DEFAULT</span>}
                    {r.description && <div className="muted role-desc">{r.description}</div>}
                  </td>
                  <td className="role-summary">{summary(r.permissions, modules)}</td>
                  <td className="num">{r.users}</td>
                  <td>{fmtDate(r.created)}</td>
                  <td className="menu-cell">
                    <RowMenu
                      label={`Actions for ${r.name}`}
                      items={[
                        { label: can(me, "roles", "edit") ? "Edit" : "View", onSelect: () => setEditing(r) },
                        ...(can(me, "roles", "delete") && !r.isDefault ? [{ label: "Delete role", onSelect: () => remove(r), danger: true }] : []),
                      ] satisfies MenuItem[]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Drawer title={editing === "new" ? "New role" : can(me, "roles", "edit") ? `Edit ${editing.name}` : editing.name} onClose={() => setEditing(null)}>
          <RoleForm
            key={editing === "new" ? "new" : editing.id}
            role={editing === "new" ? null : editing}
            modules={modules}
            readOnly={editing !== "new" && !can(me, "roles", "edit")}
            onCancel={() => setEditing(null)}
            onSaved={async () => {
              setEditing(null);
              await load();
            }}
            onExpired={onExpired}
          />
        </Drawer>
      )}

      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </section>
  );
}

function RoleForm({
  role,
  modules,
  readOnly,
  onCancel,
  onSaved,
  onExpired,
}: {
  role: Role | null;
  modules: Module[];
  readOnly: boolean;
  onCancel: () => void;
  onSaved: () => void;
  onExpired: (m: string) => void;
}) {
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [perms, setPerms] = useState<Permissions>(role?.permissions ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Ticks or unticks one box. Create / Edit / Delete need View; unticking View clears the rest. */
  const toggle = (m: Module, a: Action, on: boolean) =>
    setPerms((p) => {
      const cur: Permission = { ...p[m.key] };
      if (a === "view" && !on) {
        const next = { ...p };
        delete next[m.key];
        return next;
      }
      cur[a] = on;
      if (on) cur.view = true;
      if (m.scoped && !cur.scope) cur.scope = "own";
      return { ...p, [m.key]: cur };
    });

  const setScope = (m: Module, scope: "own" | "all") => setPerms((p) => ({ ...p, [m.key]: { ...p[m.key], view: true, scope } }));

  /** Every box on, or every box off. */
  const setAll = (on: boolean) =>
    setPerms(
      on
        ? Object.fromEntries(
            modules.map((m) => [m.key, { ...Object.fromEntries(m.actions.map((a) => [a, true])), ...(m.scoped ? { scope: "all" } : {}) }]),
          )
        : {},
    );

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Give the role a name.");
    setBusy(true);
    setError(null);
    try {
      const body = { name: name.trim(), description: description.trim() || null, permissions: perms };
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
    <form className="role-form" onSubmit={submit} noValidate>
      <div className="drawer-body">
        <label>
          Name
          <input required maxLength={60} autoFocus={!role} disabled={readOnly} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Support" />
        </label>
        <label>
          Description
          <textarea
            rows={2}
            maxLength={300}
            disabled={readOnly}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional: who this role is for"
          />
        </label>
        {role?.isDefault && (
          <p className="muted small-line">This is the default role: every account that wasn&apos;t given another role has it.</p>
        )}

        <div className="perm-head">
          <h3>Permissions</h3>
          {!readOnly && (
            <div className="row">
              <button type="button" className="link" onClick={() => setAll(true)}>
                Allow everything
              </button>
              <button type="button" className="link" onClick={() => setAll(false)}>
                Clear
              </button>
            </div>
          )}
        </div>
        <div className="perm-table-wrap">
          <table className="perm-table">
            <thead>
              <tr>
                <th>Page</th>
                {ACTIONS.map((a) => (
                  <th key={a.key} className="perm-col">
                    {a.label}
                  </th>
                ))}
                <th>Data</th>
              </tr>
            </thead>
            <tbody>
              {modules.map((m) => {
                const p = perms[m.key];
                return (
                  <tr key={m.key}>
                    <td>{m.label}</td>
                    {ACTIONS.map((a) => (
                      <td key={a.key} className="perm-col">
                        {m.actions.includes(a.key) ? (
                          <input
                            type="checkbox"
                            aria-label={`${m.label}: ${a.label}`}
                            disabled={readOnly}
                            checked={!!p?.[a.key]}
                            onChange={(e) => toggle(m, a.key, e.target.checked)}
                          />
                        ) : (
                          <span className="muted" aria-hidden="true">
                            —
                          </span>
                        )}
                      </td>
                    ))}
                    <td>
                      {m.scoped ? (
                        <select
                          aria-label={`${m.label}: whose data`}
                          disabled={readOnly || !p?.view}
                          value={p?.scope ?? "own"}
                          onChange={(e) => setScope(m, e.target.value === "all" ? "all" : "own")}
                        >
                          <option value="own">Own data</option>
                          <option value="all">All users</option>
                        </select>
                      ) : (
                        <span className="muted" aria-hidden="true">
                          —
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="hint perm-hint">
          Create, Edit and Delete include View. &ldquo;Own data&rdquo; shows each person only their own scans, cards, AI use,
          report numbers and emails; &ldquo;All users&rdquo; shows everyone&apos;s. Email gives <strong>My email</strong> (their own
          Gmail, follow-up templates and when they send: Create adds templates, Edit changes them and connects Gmail, Delete removes
          them). With own data the system email pages show only Logs (emails NoKard sent them); Templates, Mail accounts and Routing
          need All users. Giving a role to a user needs Roles: Edit.
        </p>
        {error && <p className="error">{error}</p>}
      </div>
      <div className="drawer-foot">
        {readOnly ? (
          <button type="button" onClick={onCancel}>
            Close
          </button>
        ) : (
          <>
            <button type="button" onClick={onCancel} disabled={busy}>
              Cancel
            </button>
            <button className="primary" type="submit" disabled={busy}>
              {busy ? "Saving…" : role ? "Save role" : "Create role"}
            </button>
          </>
        )}
      </div>
    </form>
  );
}
