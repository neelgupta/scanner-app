"use client";

/** Users page: add, reset password, rename and remove app users. */
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { type User, Expired, api, fmtDate, useAdmin } from "./client";
import { Dialog, type DialogSpec } from "./Dialog";

type Credentials = { title: string; username: string; password: string };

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
