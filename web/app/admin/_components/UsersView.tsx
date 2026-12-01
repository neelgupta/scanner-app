"use client";

/** Users page: add, reset password, rename and remove app users. */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { type User, Expired, api, fmtDate, timeAgo, useAdmin } from "./client";
import { Dialog, type DialogSpec } from "./Dialog";

type Credentials = { title: string; username: string; password: string };

const FILTERS = [
  { key: "all", label: "All" },
  { key: "active", label: "Active (7 days)" },
  { key: "inactive", label: "Inactive" },
  { key: "never", label: "Never logged in" },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

const SORTS = [
  { key: "name", label: "Name (A–Z)" },
  { key: "recent", label: "Last active" },
  { key: "newest", label: "Newest first" },
] as const;
type SortKey = (typeof SORTS)[number]["key"];

const WEEK_MS = 7 * 86400_000;

/** Which activity group an app user is in (admins aren't app users, so they only show under "All"). */
function activity(u: User, now: number): FilterKey | null {
  if (u.admin) return null;
  if (!u.lastSeen) return "never";
  return now - new Date(u.lastSeen).getTime() <= WEEK_MS ? "active" : "inactive";
}

export default function UsersView() {
  const { me, onExpired } = useAdmin();
  const [users, setUsers] = useState<User[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [creds, setCreds] = useState<Credentials | null>(null);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);

  /** Runs an action; shows its error, or sends you to the login when the session ended. */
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

  const load = useCallback(() => act(async () => setUsers((await api<{ users: User[] }>("GET", "/admin/api/users")).users)), [act]);

  useEffect(() => {
    load();
  }, [load]);

  // Search, filter and sort live in the address (?q=&filter=&sort=), so a view can be bookmarked or refreshed.
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const filter = (FILTERS.some((f) => f.key === params.get("filter")) ? params.get("filter") : "all") as FilterKey;
  const sort = (SORTS.some((x) => x.key === params.get("sort")) ? params.get("sort") : "name") as SortKey;
  const [search, setSearch] = useState(q);
  useEffect(() => setSearch(q), [q]);

  const setParams = useCallback(
    (changes: Record<string, string>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(changes)) {
        if (!v || (k === "filter" && v === "all") || (k === "sort" && v === "name")) next.delete(k);
        else next.set(k, v);
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  // Typing updates the list at once; the address follows shortly after.
  useEffect(() => {
    if (search === q) return;
    const t = setTimeout(() => setParams({ q: search.trim() }), 250);
    return () => clearTimeout(t);
  }, [search, q, setParams]);

  const now = Date.now();
  const counts = useMemo(() => {
    const c: Record<FilterKey, number> = { all: users?.length ?? 0, active: 0, inactive: 0, never: 0 };
    for (const u of users ?? []) {
      const a = activity(u, now);
      if (a) c[a]++;
    }
    return c;
  }, [users, now]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const list = (users ?? []).filter(
      (u) =>
        (filter === "all" || activity(u, now) === filter) &&
        (!needle || u.username.toLowerCase().includes(needle) || (u.name ?? "").toLowerCase().includes(needle)),
    );
    return list.sort((a, b) =>
      sort === "recent"
        ? (b.lastSeen ?? "").localeCompare(a.lastSeen ?? "")
        : sort === "newest"
          ? b.created.localeCompare(a.created)
          : (a.name || a.username).localeCompare(b.name || b.username),
    );
  }, [users, search, filter, sort, now]);

  const filtered = search.trim() !== "" || filter !== "all";
  const clearFilters = () => {
    setSearch("");
    setParams({ q: "", filter: "all" });
  };

  const path = (u: User) => `/admin/api/users/${encodeURIComponent(u.username)}`;

  const resetPassword = (u: User) =>
    setDialog({
      title: `Reset password for ${u.username}?`,
      message: "They'll be signed out of the app on every phone and need the new password to log in again.",
      confirmLabel: "Reset password",
      input: { label: "New password", placeholder: "Leave empty to generate one", type: "password-optional" },
      onConfirm: async (custom) => {
        if (custom && custom.length < 8) return "A password must be at least 8 characters.";
        await act(async () => {
          const r = await api<{ username: string; password: string }>("POST", `${path(u)}/reset-password`, custom ? { password: custom } : {});
          // Your own reset signs this page out too; the next action asks you to log in with the new password.
          setCreds({ title: `New password for ${r.username}`, username: r.username, password: r.password });
        });
      },
    });
  const rename = (u: User) =>
    setDialog({
      title: `Rename ${u.username}`,
      message: "The full name shown in the app and in this list. The username stays the same.",
      confirmLabel: "Save",
      input: { label: "Full name", initial: u.name ?? "", placeholder: "e.g. Asha Patel" },
      onConfirm: async (name) => {
        await act(async () => {
          await api("PATCH", path(u), { name: name.trim() || null });
          await load();
        });
      },
    });
  const remove = (u: User) =>
    setDialog({
      title: `Remove ${u.username}?`,
      message:
        "They're signed out of the app immediately and can't log in again. Their Google Sheet and card photos stay in their own Google Drive. This can't be undone.",
      confirmLabel: "Remove user",
      danger: true,
      onConfirm: async () => {
        await act(async () => {
          await api("DELETE", path(u));
          await load();
        });
      },
    });

  const admins = users?.filter((u) => u.admin).length ?? 0;

  return (
    <section>
      <div className="head">
        <div>
          <h1>Users</h1>
          <p className="muted">
            {users ? `${users.length - admins} app ${users.length - admins === 1 ? "user" : "users"}` : "Loading…"}
          </p>
        </div>
        <button className="primary" onClick={() => setAdding(true)}>
          + Add user
        </button>
      </div>

      {creds && <CredentialsBox creds={creds} onDone={() => setCreds(null)} />}

      {adding && (
        <AddUser
          onCancel={() => setAdding(false)}
          onCreated={async (c) => {
            setAdding(false);
            setCreds(c);
            await load();
          }}
          onExpired={onExpired}
        />
      )}

      {error && <p className="error">{error}</p>}

      <div className="toolbar">
        <label className="search">
          <span className="sr-only">Search users</span>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path
              fill="currentColor"
              d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"
            />
          </svg>
          <input
            type="search"
            placeholder="Search by username or name"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setSearch("")}
          />
        </label>
        <label className="sort">
          <span>Sort</span>
          <select value={sort} onChange={(e) => setParams({ sort: e.target.value })}>
            {SORTS.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="chips" role="group" aria-label="Filter users">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            className={filter === f.key ? "chip on" : "chip"}
            aria-pressed={filter === f.key}
            onClick={() => setParams({ filter: f.key })}
          >
            {f.label} <span className="chip-count">{counts[f.key]}</span>
          </button>
        ))}
      </div>

      <div className="card list">
        {users && filtered && (
          <p className="result-line">
            Showing {visible.length} of {users.length}
            <button className="link" onClick={clearFilters}>
              Clear
            </button>
          </p>
        )}
        <table className="users">
          <thead>
            <tr>
              <th>User</th>
              <th>Role</th>
              <th>Last active</th>
              <th>Created</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users && visible.length === 0 && (
              <tr>
                <td colSpan={5} className="empty-row">
                  No users match.{" "}
                  <button className="link" onClick={clearFilters}>
                    Clear search and filters
                  </button>
                </td>
              </tr>
            )}
            {visible.map((u) => {
              const isMe = u.username === me.username;
              return (
                <tr key={u.username}>
                  <td>
                    <div>
                      <strong>{u.username}</strong>
                      {isMe && <span className="you">(you)</span>}
                    </div>
                    {u.name && <div className="name">{u.name}</div>}
                  </td>
                  <td>
                    <span className={u.admin ? "badge admin" : "badge"}>{u.admin ? "ADMIN" : "USER"}</span>
                  </td>
                  <td>{u.admin ? "—" : timeAgo(u.lastSeen ?? null)}</td>
                  <td>{fmtDate(u.created)}</td>
                  <td>
                    <div className="actions">
                      <button onClick={() => resetPassword(u)}>Reset password</button>
                      <button onClick={() => rename(u)}>Rename</button>
                      {!isMe && !u.admin && (
                        <button className="danger" onClick={() => remove(u)}>
                          Remove
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">Removing a user or resetting their password signs them out of the app immediately.</p>
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </section>
  );
}

function CredentialsBox({ creds, onDone }: { creds: Credentials; onDone: () => void }) {
  const [copied, setCopied] = useState<string>("Copy");
  async function copy() {
    try {
      await navigator.clipboard.writeText(`NoCard login\nUsername: ${creds.username}\nPassword: ${creds.password}`);
      setCopied("Copied");
      setTimeout(() => setCopied("Copy"), 1500);
    } catch {
      setCopied("Select and copy");
    }
  }
  return (
    <div className="card creds">
      <div>
        <strong>{creds.title}</strong>
        <p className="muted">Give these to the user. The password is shown only now.</p>
        <div className="credrow">
          <span>Username</span>
          <code>{creds.username}</code>
        </div>
        <div className="credrow">
          <span>Password</span>
          <code>{creds.password}</code>
        </div>
      </div>
      <div className="credbtns">
        <button onClick={copy}>{copied}</button>
        <button className="link" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}

function AddUser({
  onCancel,
  onCreated,
  onExpired,
}: {
  onCancel: () => void;
  onCreated: (c: Credentials) => void;
  onExpired: (message: string) => void;
}) {
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { username: username.trim() };
      if (name.trim()) body.name = name.trim();
      if (password) body.password = password;
      const r = await api<{ username: string; password: string }>("POST", "/admin/api/users", body);
      onCreated({ title: `Created ${r.username}`, username: r.username, password: r.password });
    } catch (err) {
      if (err instanceof Expired) onExpired(err.message);
      else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>New user</h2>
      <div className="grid">
        <label>
          Username
          <input required minLength={2} maxLength={64} placeholder="e.g. asha" autoComplete="off" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label>
          Full name
          <input maxLength={100} placeholder="e.g. Asha Patel" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Password
          <input
            minLength={8}
            maxLength={200}
            placeholder="Leave empty to generate one"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button className="primary" type="submit" disabled={busy}>
          Create user
        </button>
        <button type="button" className="link" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
