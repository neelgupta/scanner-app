"use client";

/**
 * Email account: where template emails are sent from. Gmail (Google's page asks to let NoKard send email, nothing
 * else) or any email over SMTP (Outlook, Zoho, company mail). One account at a time, the same one the app shows:
 * connecting another replaces it. Google sends the browser back here with ?connected=1 or ?error=….
 */
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { fmtDate } from "../../admin/_components/client";
import { Dialog, type DialogSpec } from "../../admin/_components/Dialog";
import { type EmailSetup, type SendingAccount, api, useAct } from "./client";

/** Settings for common providers, filled in when the email address matches. */
const PRESETS: { match: RegExp; host: string; port: number; note: string }[] = [
  { match: /@(outlook|hotmail|live)\./i, host: "smtp.office365.com", port: 587, note: "Outlook needs an app password if two-step sign-in is on." },
  { match: /@zoho/i, host: "smtp.zoho.in", port: 465, note: "Zoho: use smtp.zoho.com outside India, and an app-specific password." },
  { match: /@(yahoo|ymail)\./i, host: "smtp.mail.yahoo.com", port: 465, note: "Yahoo needs an app password." },
  { match: /@(gmail|googlemail)\./i, host: "smtp.gmail.com", port: 465, note: "Gmail over SMTP needs an app password. Connect Gmail above is easier." },
];

export default function AccountView() {
  const [setup, setSetup] = useState<EmailSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [smtpOpen, setSmtpOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  const act = useAct(setError);
  const params = useSearchParams();
  const router = useRouter();

  const load = useCallback(
    () => act(async () => setSetup(await api<EmailSetup>("GET", "/email/templates"))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  // Back from Google: say how it went, then clean the address.
  useEffect(() => {
    const connected = params.get("connected");
    const err = params.get("error");
    if (!connected && !err) return;
    if (connected) setNotice("Gmail connected. Your template emails go out from it now.");
    if (err) setError(err);
    router.replace("/portal/account", { scroll: false });
  }, [params, router]);

  const connectGmail = () =>
    act(async () => {
      setBusy(true);
      try {
        const { url } = await api<{ url: string }>("POST", "/email/gmail/web");
        window.location.href = url;
      } finally {
        setBusy(false);
      }
    });

  const disconnect = (a: SendingAccount) =>
    setDialog({
      title: `Disconnect ${a.email}?`,
      message: "Template emails wait (on the phone too) until you connect an account again. Nothing is deleted.",
      confirmLabel: "Disconnect",
      danger: true,
      onConfirm: async () => {
        await act(async () => {
          await api("DELETE", "/email/gmail");
          setNotice(null);
          await load();
        });
      },
    });

  const a = setup?.account ?? null;

  return (
    <section>
      <div className="head">
        <div>
          <h1>Email account</h1>
          <p className="muted">Where your template emails are sent from, so replies come straight to you. The app uses the same account.</p>
        </div>
      </div>
      {notice && <p className="success">{notice}</p>}
      {error && <p className="error">{error}</p>}

      {setup && (
        <div className="card">
          {a ? (
            <div className="portal-account">
              <div>
                <span className="badge green">CONNECTED</span>
                <h2>{a.email}</h2>
                <p className="muted">
                  {a.kind === "gmail" ? "Gmail" : `SMTP · ${a.smtp?.host}:${a.smtp?.port}`}
                  {a.fromName ? ` · shown as "${a.fromName}"` : ""} · since {fmtDate(a.connectedAt)}
                </p>
              </div>
              <div className="row">
                {a.kind === "smtp" && <button onClick={() => setSmtpOpen(true)}>Edit</button>}
                <button className="danger" onClick={() => disconnect(a)}>
                  Disconnect
                </button>
              </div>
            </div>
          ) : (
            <>
              <h2>No account connected</h2>
              <p className="muted">
                Until you connect one, template emails wait.
                {setup.waitingForGmail > 0 && ` ${setup.waitingForGmail} ${setup.waitingForGmail === 1 ? "is" : "are"} waiting now and go out once you connect.`}
              </p>
            </>
          )}
        </div>
      )}

      {setup && (
        <div className="portal-connect">
          <div className="card">
            <h2>Gmail</h2>
            <p className="muted">Sign in with Google and allow NoKard to send email. It can't read your mail.</p>
            {setup.gmailAvailable ? (
              <button className="primary" disabled={busy} onClick={connectGmail}>
                {a?.kind === "gmail" ? "Use another Gmail" : "Connect Gmail"}
              </button>
            ) : (
              <p className="muted">Not set up on this server yet. Use another email account instead.</p>
            )}
          </div>
          <div className="card">
            <h2>Other email (SMTP)</h2>
            <p className="muted">Outlook, Zoho, Yahoo or your company's mail. You need its SMTP server and an (app) password.</p>
            <button onClick={() => setSmtpOpen(true)}>{a?.kind === "smtp" ? "Change SMTP account" : "Connect with SMTP"}</button>
          </div>
        </div>
      )}
      {a && <p className="muted small">Connecting another account replaces {a.email}.</p>}

      {smtpOpen && setup && (
        <SmtpForm
          current={a?.kind === "smtp" ? a : null}
          onCancel={() => setSmtpOpen(false)}
          onSaved={async () => {
            setSmtpOpen(false);
            setNotice("Email account connected. Your template emails go out from it now.");
            await load();
          }}
        />
      )}
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </section>
  );
}

function SmtpForm({ current, onCancel, onSaved }: { current: SendingAccount | null; onCancel: () => void; onSaved: () => void }) {
  const [fromEmail, setFromEmail] = useState(current?.email ?? "");
  const [fromName, setFromName] = useState(current?.fromName ?? "");
  const [host, setHost] = useState(current?.smtp?.host ?? "");
  const [port, setPort] = useState(String(current?.smtp?.port ?? 587));
  const [user, setUser] = useState(current?.smtp?.user ?? "");
  const [pass, setPass] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const act = useAct(setError);
  const preset = PRESETS.find((p) => p.match.test(fromEmail));

  /** Typing the address fills in the server for well-known providers (and the login, which is usually the address). */
  const onEmail = (v: string) => {
    if (!user || user === fromEmail) setUser(v);
    const p = PRESETS.find((x) => x.match.test(v));
    if (p && (!host || PRESETS.some((x) => x.host === host))) {
      setHost(p.host);
      setPort(String(p.port));
    }
    setFromEmail(v);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    await act(async () => {
      await api("POST", "/email/smtp", { fromEmail, fromName: fromName || null, host, port: Number(port), user: user || null, pass: pass || null });
      onSaved();
    });
    setBusy(false);
  }

  return (
    <form className="card" onSubmit={submit} noValidate>
      <h2>{current ? "Edit SMTP account" : "Connect with SMTP"}</h2>
      <p className="muted">We check the login before saving. The password is stored encrypted and never shown again.</p>
      <div className="grid">
        <label>
          Send from (email address)
          <input type="email" required autoFocus value={fromEmail} placeholder="you@company.com" onChange={(e) => onEmail(e.target.value)} />
        </label>
        <label>
          Your name (optional)
          <input maxLength={80} value={fromName} placeholder="Shown to people you email" onChange={(e) => setFromName(e.target.value)} />
        </label>
      </div>
      <div className="grid">
        <label>
          SMTP server
          <input required value={host} placeholder="smtp.company.com" onChange={(e) => setHost(e.target.value.trim())} />
          {preset && <span className="hint">{preset.note}</span>}
        </label>
        <label>
          Port
          <select value={port} onChange={(e) => setPort(e.target.value)}>
            <option value="587">587 (STARTTLS, most common)</option>
            <option value="465">465 (SSL)</option>
            <option value="2525">2525</option>
            <option value="25">25</option>
          </select>
        </label>
      </div>
      <div className="grid">
        <label>
          Username
          <input autoComplete="off" value={user} placeholder="Usually your email address" onChange={(e) => setUser(e.target.value)} />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="new-password"
            value={pass}
            placeholder={current ? "Leave empty to keep the saved one" : "App password"}
            onChange={(e) => setPass(e.target.value)}
          />
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button className="primary" type="submit" disabled={busy}>
          {busy ? "Checking…" : current ? "Save" : "Connect"}
        </button>
        <button type="button" className="link" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
