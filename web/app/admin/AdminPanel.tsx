"use client";

/**
 * NoCard admin panel: log in with an admin account, then create, rename, promote, reset and remove app users.
 * Talks to /login, /me and /admin/api/* on this same server. The login token lives only in this browser tab.
 */
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";

type User = { username: string; name?: string; created: string; admin: boolean };
type Me = { username: string; name: string | null; admin: boolean };
type Credentials = { title: string; username: string; password: string };

/** An in-page confirmation dialog (replaces the browser's confirm/prompt boxes). */
type DialogSpec = {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  /** Optional text field (rename, custom password). */
  input?: { label: string; initial?: string; placeholder?: string; type?: "text" | "password-optional" };
  /** Return an error message to keep the dialog open, or nothing to close it. */
  onConfirm: (value: string) => Promise<string | void> | string | void;
};

const TOKEN_KEY = "nocard.admin.token";

function readToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
function saveToken(t: string | null) {
  try {
    if (t) sessionStorage.setItem(TOKEN_KEY, t);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {}
}

class Expired extends Error {}

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const t = readToken();
  if (t) headers.Authorization = `Bearer ${t}`;
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data: { detail?: string } & Record<string, unknown> = {};
  try {
    data = await res.json();
  } catch {}
  if (res.status === 401 && path !== "/login") throw new Expired("Your login has expired. Please log in again.");
  if (!res.ok) throw new Error(data.detail || `Something went wrong (${res.status}).`);
  return data as T;
}

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};

export default function AdminPanel() {
  const [me, setMe] = useState<Me | null>(null);
  const [checking, setChecking] = useState(true);
  const [loginError, setLoginError] = useState<string | null>(null);

  const logout = useCallback((message?: string) => {
    saveToken(null);
    setMe(null);
    setLoginError(message ?? null);
  }, []);

  useEffect(() => {
    (async () => {
      if (!readToken()) return setChecking(false);
      try {
        const m = await api<Me>("GET", "/me");
        if (m.admin) setMe(m);
        else logout("This account isn't an admin.");
      } catch (e) {
        logout(e instanceof Expired ? e.message : undefined);
      } finally {
        setChecking(false);
      }
    })();
  }, [logout]);

  return (
    <>
      <header className="bar">
        <div className="brand">
          <span className="logo">N</span> NoCard admin
        </div>
        {me && (
          <div className="who">
            <span>{me.name || me.username}</span>
            <button className="link" onClick={() => logout()}>
              Log out
            </button>
          </div>
        )}
      </header>
      <main>
        {checking ? (
          <p className="center">Loading…</p>
        ) : me ? (
          <Users me={me} onExpired={logout} />
        ) : (
          <Login error={loginError} onLogin={setMe} onError={setLoginError} />
        )}
      </main>
    </>
  );
}

function Login({ error, onLogin, onError }: { error: string | null; onLogin: (m: Me) => void; onError: (e: string | null) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ token: string; user: Me }>("POST", "/login", { username, password });
      if (!r.user.admin) return onError("This account isn't an admin. Ask an admin to give it admin access.");
      saveToken(r.token);
      setPassword("");
      onError(null);
      onLogin(r.user);
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card narrow">
      <h1>Admin login</h1>
      <p className="muted">Use an admin username and password.</p>
      <form onSubmit={submit} autoComplete="on">
        <label>
          Username
          <input name="username" autoComplete="username" required autoFocus value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" type="submit" disabled={busy}>
          Log in
        </button>
      </form>
    </section>
  );
}

function Users({ me, onExpired }: { me: Me; onExpired: (message: string) => void }) {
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
  const setAdmin = (u: User, on: boolean) =>
    setDialog({
      title: on ? `Make ${u.username} an admin?` : `Remove admin access from ${u.username}?`,
      message: on
        ? "Admins can log in to this panel and add, change or remove any user."
        : "They can still use the app, but can no longer open this panel.",
      confirmLabel: on ? "Make admin" : "Remove admin",
      onConfirm: async () => {
        await act(async () => {
          await api("PATCH", path(u), { admin: on });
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
            {users ? `${users.length} ${users.length === 1 ? "user" : "users"} · ${admins} admin` : "Loading…"}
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

      <div className="card list">
        <table>
          <thead>
            <tr>
              <th>User</th>
              <th>Role</th>
              <th>Created</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users?.map((u) => {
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
                  <td>{fmtDate(u.created)}</td>
                  <td>
                    <div className="actions">
                      <button onClick={() => resetPassword(u)}>Reset password</button>
                      <button onClick={() => rename(u)}>Rename</button>
                      {!isMe && <button onClick={() => setAdmin(u, !u.admin)}>{u.admin ? "Remove admin" : "Make admin"}</button>}
                      {!isMe && (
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
  const [admin, setAdmin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { username: username.trim(), admin };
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
        <label className="check">
          <input type="checkbox" checked={admin} onChange={(e) => setAdmin(e.target.checked)} /> Admin (can use this panel)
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

function Dialog({ spec, onClose }: { spec: DialogSpec; onClose: () => void }) {
  const [value, setValue] = useState(spec.input?.initial ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const firstField = useRef<HTMLInputElement & HTMLButtonElement>(null);

  useEffect(() => {
    firstField.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function confirm(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const problem = await spec.onConfirm(value);
      if (problem) setError(problem);
      else onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" onSubmit={confirm}>
        <h2 id="dialog-title">{spec.title}</h2>
        <p className="muted">{spec.message}</p>
        {spec.input && (
          <label>
            {spec.input.label}
            <input
              ref={firstField}
              value={value}
              placeholder={spec.input.placeholder}
              autoComplete={spec.input.type === "password-optional" ? "new-password" : "off"}
              maxLength={200}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
        )}
        {error && <p className="error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={onClose} disabled={busy} ref={spec.input ? undefined : firstField}>
            Cancel
          </button>
          <button type="submit" className={spec.danger ? "danger-fill" : "primary"} disabled={busy}>
            {busy ? "Working…" : spec.confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
