"use client";

/**
 * Settings → Low-credit alerts: for OpenAI, Gemini and Azure, the credit loaded, who to email / WhatsApp when the
 * estimated balance falls to the limit ($5), and a Test button. See lib/creditAlerts.ts for how the balance is worked out.
 */
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Expired, api, can, useAdmin } from "./client";

type Provider = "openai" | "gemini" | "azure";
type Alert = {
  provider: Provider;
  label: string;
  creditUsd: number;
  since: string;
  limitUsd: number;
  email: string;
  whatsapp: string;
  alertedAt: string | null;
  spentUsd: number;
  balanceUsd: number;
  low: boolean;
};
type View = { alerts: Alert[]; defaultLimitUsd: number };

const PROVIDERS: { provider: Provider; label: string }[] = [
  { provider: "openai", label: "OpenAI" },
  { provider: "gemini", label: "Google Gemini" },
  { provider: "azure", label: "Azure Document Intelligence" },
];
const money = (n: number) => `$${n.toFixed(2)}`;

export function CreditAlertsCard({ onExpired }: { onExpired: (m: string) => void }) {
  const { me } = useAdmin();
  const canEdit = can(me, "settings", "edit");
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Provider | null>(null);
  const [results, setResults] = useState<Partial<Record<Provider, string>>>({});

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof Expired) onExpired(e.message);
      else setError((e as Error).message);
    },
    [onExpired],
  );
  useEffect(() => {
    api<View>("GET", "/admin/api/credit-alerts").then(setView, fail);
  }, [fail]);

  const test = async (provider: Provider) => {
    setResults((r) => ({ ...r, [provider]: "Sending…" }));
    try {
      const { results: rs } = await api<{ results: { channel: string; ok: boolean; message: string }[] }>("POST", "/admin/api/credit-alerts", { provider });
      setResults((r) => ({ ...r, [provider]: rs.map((x) => `${x.channel}: ${x.ok ? "✓" : "✗"} ${x.message}`).join("  ·  ") }));
    } catch (e) {
      setResults((r) => ({ ...r, [provider]: undefined }));
      fail(e);
    }
  };

  const remove = async (provider: Provider) => {
    try {
      setView(await api<View>("DELETE", "/admin/api/credit-alerts", { provider }));
    } catch (e) {
      fail(e);
    }
  };

  return (
    <div className="card">
      <h2>Low-credit alerts</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        OpenAI, Gemini and Azure don&apos;t share the remaining balance, so enter the credit each account has and the server
        subtracts what the app spends (estimated from list prices). When the estimate reaches the limit, that account&apos;s
        holder gets an email and a WhatsApp message, once. Enter the real balance again whenever you add credit.
      </p>
      {error && <p className="error">{error}</p>}
      {!view && !error && <p className="muted">Loading…</p>}
      {view && (
        <div className="keys">
          {PROVIDERS.map(({ provider, label }) => {
            const a = view.alerts.find((x) => x.provider === provider);
            return (
              <section key={provider} className="keys-group">
                <div className="keys-head">
                  <div>
                    <h3>{label}</h3>
                    {a ? (
                      <p className={a.low ? "error" : "muted"} style={{ margin: 0 }}>
                        About <strong>{money(a.balanceUsd)}</strong> left of {money(a.creditUsd)} · alert at {money(a.limitUsd)}
                        {a.low && (a.alertedAt ? " · alert sent" : " · low")}
                        <br />
                        {a.email || "no email"} · {a.whatsapp || "no WhatsApp"}
                      </p>
                    ) : (
                      <p className="muted" style={{ margin: 0 }}>Not set up.</p>
                    )}
                  </div>
                  {editing !== provider && canEdit && (
                    <div className="row">
                      {a && <button onClick={() => test(provider)}>Send test</button>}
                      <button className={a ? "" : "primary"} onClick={() => setEditing(provider)}>
                        {a ? "Change" : "Set up"}
                      </button>
                      {a && (
                        <button className="link danger" onClick={() => remove(provider)}>
                          Remove
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {editing === provider && (
                  <AlertForm
                    alert={a}
                    defaultLimit={view.defaultLimitUsd}
                    onCancel={() => setEditing(null)}
                    onSaved={(v) => {
                      setView(v);
                      setEditing(null);
                    }}
                    onExpired={onExpired}
                    provider={provider}
                  />
                )}
                {results[provider] && <p className="keys-test">{results[provider]}</p>}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AlertForm({
  provider,
  alert,
  defaultLimit,
  onCancel,
  onSaved,
  onExpired,
}: {
  provider: Provider;
  alert?: Alert;
  defaultLimit: number;
  onCancel: () => void;
  onSaved: (v: View) => void;
  onExpired: (m: string) => void;
}) {
  const [credit, setCredit] = useState("");
  const [limit, setLimit] = useState(String(alert?.limitUsd ?? defaultLimit));
  const [email, setEmail] = useState(alert?.email ?? "");
  const [whatsapp, setWhatsapp] = useState(alert?.whatsapp ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const creditUsd = credit.trim() === "" ? undefined : Number(credit);
    if (creditUsd === undefined && !alert) return setError("Enter the balance this account has now.");
    if ((creditUsd !== undefined && !Number.isFinite(creditUsd)) || !Number.isFinite(Number(limit))) return setError("Amounts are numbers in dollars.");
    if (!email.trim() && !whatsapp.trim()) return setError("Add an email address, a WhatsApp number, or both.");
    setBusy(true);
    setError(null);
    try {
      onSaved(await api<View>("PUT", "/admin/api/credit-alerts", { provider, creditUsd, limitUsd: Number(limit), email, whatsapp }));
    } catch (err) {
      if (err instanceof Expired) onExpired(err.message);
      else setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="keys-form">
      <label>
        Balance now (USD)
        <input
          inputMode="decimal"
          value={credit}
          placeholder={alert ? `Leave empty to keep counting from ${money(alert.creditUsd)}` : "e.g. 20"}
          onChange={(e) => setCredit(e.target.value)}
        />
      </label>
      <label>
        Alert when it falls to (USD)
        <input inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} />
      </label>
      <label>
        Account holder&apos;s email
        <input type="email" value={email} placeholder="owner@example.com" onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>
        Account holder&apos;s WhatsApp number
        <input value={whatsapp} placeholder="+91 98765 43210" onChange={(e) => setWhatsapp(e.target.value)} />
      </label>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}
