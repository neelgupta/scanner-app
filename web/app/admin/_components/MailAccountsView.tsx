"use client";

/**
 * Email → Mail accounts: the mailboxes system email goes out from. SMTP, or a Gmail account connected with Google
 * sign-in. Active ones take turns (round-robin); a routing rule can pin a category to one.
 * One row card per mailbox; "Add mail account" asks Google or SMTP first, then the SMTP form opens in a dialog.
 */
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api, timeAgo } from "./client";
import { Dialog, type DialogSpec } from "./Dialog";
import { EmailHeader, ICON, type MailAccount, Modal, Svg, Toggle, useEmailPerms, useFail } from "./emailClient";

type Data = {
  accounts: MailAccount[];
  fallback: { label: string; fromEmail: string } | null;
  google: { ready: boolean; redirectUri: string };
};

type TestResult = { ok: boolean; error?: string; reconnect?: boolean; busy?: boolean };

export default function MailAccountsView() {
  const fail = useFail();
  const perm = useEmailPerms();
  const router = useRouter();
  const params = useSearchParams();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [editing, setEditing] = useState<MailAccount | "new" | null>(null);
  const [tests, setTests] = useState<Record<string, TestResult>>({});
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  const [connecting, setConnecting] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>("GET", "/admin/api/mail-accounts"));
      setError(null);
    } catch (e) {
      setError(fail(e));
    }
  }, [fail]);

  useEffect(() => {
    void load();
  }, [load]);

  // Back from Google: ?connected=1 or ?error=…; shown once, then removed from the address.
  useEffect(() => {
    const connected = params.get("connected");
    const err = params.get("error");
    if (!connected && !err) return;
    setNote(connected ? { ok: true, text: "Gmail mailbox connected. It's active and takes its turn sending." } : { ok: false, text: err ?? "" });
    router.replace("/admin/email/accounts");
  }, [params, router]);

  async function setActive(a: MailAccount, active: boolean) {
    setData((d) => d && { ...d, accounts: d.accounts.map((x) => (x.id === a.id ? { ...x, active } : x)) });
    try {
      await api("PATCH", `/admin/api/mail-accounts/${a.id}/active`, { active });
    } catch (e) {
      setError(fail(e));
      void load();
    }
  }

  async function test(a: MailAccount) {
    setTests((t) => ({ ...t, [a.id]: { ok: false, busy: true } }));
    try {
      const r = await api<TestResult>("POST", `/admin/api/mail-accounts/${a.id}/test`);
      setTests((t) => ({ ...t, [a.id]: r }));
    } catch (e) {
      setTests((t) => ({ ...t, [a.id]: { ok: false, error: fail(e) } }));
    }
  }

  function remove(a: MailAccount) {
    setDialog({
      title: `Delete ${a.label}?`,
      message: `${a.fromEmail} won't send any more email. Routing rules that use it fall back to the other mailboxes; past logs keep its name.`,
      confirmLabel: "Delete",
      danger: true,
      onConfirm: async () => {
        try {
          await api("DELETE", `/admin/api/mail-accounts/${a.id}`);
          await load();
        } catch (e) {
          return fail(e);
        }
      },
    });
  }

  async function connectGoogle() {
    setConnecting(true);
    try {
      const { url } = await api<{ url: string }>("POST", "/admin/api/mail-accounts/oauth/google/start");
      window.location.href = url;
    } catch (e) {
      setChoosing(false);
      setNote({ ok: false, text: fail(e) });
      setConnecting(false);
    }
  }

  const accounts = data?.accounts ?? [];
  const active = accounts.filter((a) => a.active);
  const count = data ? `${accounts.length} account${accounts.length === 1 ? "" : "s"}` : "Mailboxes";

  return (
    <>
      <EmailHeader
        title="Mail accounts"
        sub={`${count}: emails take turns across every active one, so no single mailbox hits its sending limit.`}
        action={
          perm.create && (
            <button className="primary btn-icon" onClick={() => setChoosing(true)}>
              <Svg d={ICON.plus} /> Add mail account
            </button>
          )
        }
      />
      {note && (
        <div className={note.ok ? "card creds" : "card notice"} role="status">
          <span>
            {note.ok ? "✓ " : ""}
            {note.text}
          </span>
          <button className="link" onClick={() => setNote(null)}>
            Dismiss
          </button>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {data && !active.length && (
        <div className="card notice">
          {data.fallback ? (
            <>
              No mailbox is active, so emails go from the server default in web/.env: <strong>{data.fallback.fromEmail}</strong>.
            </>
          ) : (
            <>No mailbox is active, so no email can be sent. Add one and turn it on.</>
          )}
        </div>
      )}

      {!data && !error && <p className="center">Loading…</p>}
      {data && !accounts.length && (
        <div className="acct-empty">
          <span className="acct-icon big">
            <Svg d={ICON.mail} size={22} />
          </span>
          <strong>No mail accounts yet</strong>
          <span className="muted">Connect a Gmail account or add any SMTP mailbox to start sending.</span>
          {perm.create && (
            <button className="primary btn-icon" onClick={() => setChoosing(true)}>
              <Svg d={ICON.plus} /> Add mail account
            </button>
          )}
        </div>
      )}
      <div className="acct-list">
        {accounts.map((a) => {
          const t = tests[a.id];
          const google = a.authType === "oauth_google";
          return (
            <article key={a.id} className={a.active ? "acct" : "acct off"}>
              <span className="acct-icon">
                <Svg d={ICON.mail} size={18} />
              </span>
              <div className="acct-main">
                <div className="acct-title">
                  <strong>{a.label}</strong>
                  {google && <span className="pill">Google</span>}
                  {a.active ? (
                    <span className="pill green">
                      <Svg d={ICON.check} size={13} /> Active
                    </span>
                  ) : (
                    <span className="pill">
                      <Svg d={ICON.circle} size={13} /> Disabled
                    </span>
                  )}
                </div>
                <div className="acct-sub">
                  {a.fromName ? `${a.fromName} ‹${a.fromEmail}›` : a.fromEmail}
                  {!google && a.smtpHost && ` · ${a.smtpHost}:${a.smtpPort}`}
                  {a.lastUsedAt && ` · last used ${timeAgo(a.lastUsedAt).toLowerCase()}`}
                </div>
                {t && !t.busy && (
                  <div className={t.ok ? "acct-test ok" : "acct-test bad"}>
                    {t.ok ? "✓ Connection works" : t.error}
                    {t.reconnect && google && (
                      <>
                        {" "}
                        <button className="link" onClick={connectGoogle}>
                          Reconnect
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
              <div className="acct-actions">
                <Toggle on={a.active} label={`${a.label} active`} disabled={!perm.edit} onChange={(on) => setActive(a, on)} />
                {perm.edit && (
                  <>
                    <button className="btn-outline btn-sm" onClick={() => test(a)} disabled={t?.busy} title="Log in without sending anything">
                      <Svg d={ICON.plug} size={15} /> {t?.busy ? "Testing…" : "Test"}
                    </button>
                    <button className="icon-btn ghost" title="Edit" aria-label={`Edit ${a.label}`} onClick={() => setEditing(a)}>
                      <Svg d={ICON.pencil} />
                    </button>
                  </>
                )}
                {perm.del && (
                  <button className="icon-btn ghost danger" title="Delete" aria-label={`Delete ${a.label}`} onClick={() => remove(a)}>
                    <Svg d={ICON.trash} />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {accounts.length > 0 && (
        <p className="muted small-line">Test logs in to the mail server without sending anything. Gmail and Outlook SMTP need an app password, not the normal one.</p>
      )}

      {choosing && (
        <Modal title="Add mail account" sub="Emails take turns across every active account added here." onClose={() => setChoosing(false)} busy={connecting}>
          <div className="choice-list">
            <button type="button" className="choice" onClick={connectGoogle} disabled={connecting || !data?.google.ready}>
              <span className="choice-icon green">
                <Svg d={ICON.mail} size={18} />
              </span>
              <span>
                <strong>{connecting ? "Opening Google…" : "Connect Google Account"}</strong>
                <small>Sign in with Google: no password is ever entered here.</small>
              </span>
            </button>
            {data && !data.google.ready && (
              <p className="choice-note">
                Needs the Google web client ID and secret in{" "}
                <Link className="link" href="/admin/settings#api-keys">
                  Settings → API keys
                </Link>
                .
              </p>
            )}
            {data?.google.ready && (
              <p className="choice-note">
                Google must allow this callback (Authorized redirect URIs): <span className="mono">{data.google.redirectUri}</span>
              </p>
            )}
            <button
              type="button"
              className="choice"
              onClick={() => {
                setChoosing(false);
                setEditing("new");
              }}
            >
              <span className="choice-icon">
                <Svg d={ICON.sliders} size={18} />
              </span>
              <span>
                <strong>Add custom SMTP account</strong>
                <small>Enter the host, port and login yourself.</small>
              </span>
            </button>
          </div>
        </Modal>
      )}
      {editing && (
        <AccountForm
          account={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

function AccountForm({ account, onClose, onSaved }: { account: MailAccount | null; onClose: () => void; onSaved: () => void }) {
  const fail = useFail();
  const google = account?.authType === "oauth_google";
  const [f, setF] = useState({
    label: account?.label ?? "",
    fromName: account?.fromName ?? "",
    fromEmail: account?.fromEmail ?? "",
    smtpHost: account?.smtpHost ?? "",
    smtpPort: String(account?.smtpPort ?? 587),
    smtpUser: account?.smtpUser ?? "",
    smtpPass: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const ready = google ? !!f.label.trim() : !!(f.label.trim() && f.fromEmail.trim() && f.smtpHost.trim() && f.smtpPort.trim());

  async function save(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = google ? { label: f.label } : { ...f, smtpPort: Number(f.smtpPort), smtpPass: f.smtpPass || null };
      if (account) await api("PUT", `/admin/api/mail-accounts/${account.id}`, body);
      else await api("POST", "/admin/api/mail-accounts", body);
      onSaved();
    } catch (err) {
      setError(fail(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={account ? `Edit ${account.label}` : "Add SMTP mail account"}
      sub={google ? undefined : "Emails take turns across every active account, spreading the load instead of sending everything from one mailbox."}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="account-form" className="primary" disabled={busy || !ready}>
            {busy ? "Saving…" : account ? "Save" : "Add account"}
          </button>
        </>
      }
    >
      <form id="account-form" className="modal-body" onSubmit={save}>
        <label>
          Label
          <input value={f.label} onChange={set("label")} maxLength={100} required placeholder="e.g. Primary Gmail" autoFocus />
        </label>
        {google ? (
          <p className="muted">
            Gmail mailbox <strong>{account?.fromEmail}</strong>, connected with Google. To use another account, connect it again.
          </p>
        ) : (
          <div className="two-col">
            <label>
              From name
              <input value={f.fromName} onChange={set("fromName")} maxLength={100} placeholder="e.g. NoKard Team" />
            </label>
            <label>
              From email
              <input type="email" value={f.fromEmail} onChange={set("fromEmail")} required placeholder="you@example.com" />
            </label>
            <label>
              SMTP host
              <input value={f.smtpHost} onChange={set("smtpHost")} required placeholder="smtp.gmail.com" />
            </label>
            <label>
              SMTP port
              <input inputMode="numeric" value={f.smtpPort} onChange={set("smtpPort")} required placeholder="587" />
            </label>
            <label>
              SMTP username
              <input value={f.smtpUser} onChange={set("smtpUser")} autoComplete="off" placeholder="Usually the email address" />
            </label>
            <label>
              SMTP password
              <input
                type="password"
                value={f.smtpPass}
                onChange={set("smtpPass")}
                autoComplete="new-password"
                placeholder={account?.hasPassword ? "Leave blank to keep the saved one" : "App password"}
              />
            </label>
          </div>
        )}
        {!google && <p className="hint">Port 587 (STARTTLS) or 465 (SSL). Gmail and Outlook need an app password.</p>}
        {error && <p className="error">{error}</p>}
      </form>
    </Modal>
  );
}
