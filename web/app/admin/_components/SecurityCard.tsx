"use client";

/** Settings → Security (admins): your two-step login, and who has been logging in to the panel and the app. */
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { BackupCodes } from "./BackupCodes";
import { Expired, api, timeAgo } from "./client";

type Event = { at: string; username: string; ip: string; ok: boolean; reason: string };
type View = { events: Event[]; twoStep: boolean; backupCodesLeft: number };

export function SecurityCard({ onExpired }: { onExpired: (m: string) => void }) {
  const [view, setView] = useState<View | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof Expired) onExpired(e.message);
      else setError((e as Error).message);
    },
    [onExpired],
  );
  const load = useCallback(() => api<View>("GET", "/admin/api/security").then(setView, fail), [fail]);
  useEffect(() => {
    load();
  }, [load]);

  const run = async (action: "backup-codes" | "reset") => {
    if (!/^\d{6}$/.test(code.trim())) return setError("Enter the 6-digit code from your authenticator app.");
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ backupCodes?: string[] }>("POST", "/admin/api/security", { action, code: code.trim() });
      setCode("");
      if (action === "reset") return onExpired("Log in again to set up two-step login on your new phone.");
      setCodes(r.backupCodes ?? null);
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <h2>Security</h2>
      <p className="muted">
        {view?.twoStep === false
          ? "Two-step login is off because APP_ENV=development is set on this server."
          : "Your account uses two-step login."}
        {view?.twoStep && ` ${view.backupCodesLeft} backup code${view.backupCodesLeft === 1 ? "" : "s"} left.`}
      </p>
      {view?.twoStep === false ? null : codes ? (
        <BackupCodes codes={codes} onDone={() => setCodes(null)} />
      ) : (
        <form
          className="row"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            run("backup-codes");
          }}
        >
          <input
            className="code-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="6-digit code"
            aria-label="Code from your authenticator app"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <button type="submit" disabled={busy}>
            New backup codes
          </button>
          <button type="button" disabled={busy} onClick={() => run("reset")}>
            Move to a new phone
          </button>
        </form>
      )}
      {error && <p className="error">{error}</p>}

      <h3>Recent logins</h3>
      {view && !view.events.length && <p className="muted">Nothing yet.</p>}
      {!!view?.events.length && (
        <div className="login-log">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Account</th>
                <th>Address</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {view.events.map((e, i) => (
                <tr key={i}>
                  <td title={new Date(e.at).toLocaleString()}>{timeAgo(e.at)}</td>
                  <td>{e.username}</td>
                  <td>{e.ip}</td>
                  <td className={e.ok ? "" : "error"}>{e.ok ? `Signed in (${e.reason})` : `Failed: ${e.reason}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Failed tries at the app&apos;s login are listed too. Successful app logins are under User activity.</p>
        </div>
      )}
    </div>
  );
}
