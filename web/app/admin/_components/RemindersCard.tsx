"use client";

/**
 * Settings → Reminders: the days the automatic reminders go out (push first, then email if a template is published):
 * before a plan ends, and after someone last opened the app. The server reads them within a minute.
 */
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Expired, api, can, useAdmin } from "./client";

type View = { expiring: number[]; away: number[]; defaults: { expiring: number[]; away: number[] } };

const parse = (text: string) =>
  text
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number);

export function RemindersCard({ onExpired }: { onExpired: (m: string) => void }) {
  const { me } = useAdmin();
  const canEdit = can(me, "settings", "edit");
  const [view, setView] = useState<View | null>(null);
  const [expiring, setExpiring] = useState("");
  const [away, setAway] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const show = (v: View) => {
    setView(v);
    setExpiring(v.expiring.join(", "));
    setAway(v.away.join(", "));
  };
  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof Expired) onExpired(e.message);
      else setError((e as Error).message);
    },
    [onExpired],
  );
  useEffect(() => {
    api<View>("GET", "/admin/api/reminders").then((v) => {
      setView(v);
      setExpiring(v.expiring.join(", "));
      setAway(v.away.join(", "));
    }, fail);
  }, [fail]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      show(await api<View>("PUT", "/admin/api/reminders", { expiring: parse(expiring), away: parse(away) }));
      setSaved(true);
    } catch (err) {
      fail(err);
    }
    setBusy(false);
  };

  return (
    <div className="card">
      <h2>Reminders</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Automatic reminders go to the user&apos;s phone as a push notification first, and by email too when a template is
        published (admin → Email → Templates). Each reminder is sent once. Separate days with commas.
      </p>
      {error && <p className="error">{error}</p>}
      {!view && !error && <p className="muted">Loading…</p>}
      {view && (
        <form onSubmit={submit} className="keys-form">
          <label>
            Plan ending soon: days before the plan ends
            <input value={expiring} disabled={!canEdit} onChange={(e) => setExpiring(e.target.value)} placeholder={view.defaults.expiring.join(", ")} />
          </label>
          <label>
            Come back: days since the user last opened the app
            <input value={away} disabled={!canEdit} onChange={(e) => setAway(e.target.value)} placeholder={view.defaults.away.join(", ")} />
          </label>
          <p className="muted" style={{ margin: 0 }}>
            Whole days, 1 to 60, up to 8 of each. Example: 7, 5, 3, 1 sends a reminder 7, 5, 3 and 1 day before the plan ends.
            Come-back reminders stop after the last day listed.
          </p>
          {canEdit && (
            <div className="row">
              <button type="submit" className="primary" disabled={busy}>
                {busy ? "Saving…" : "Save"}
              </button>
              {saved && <span className="muted">Saved. In use within a minute.</span>}
            </div>
          )}
        </form>
      )}
    </div>
  );
}
