"use client";

/**
 * Settings: what the whole app uses, in one place (it used to be a tab under Plans). API keys (AI, Razorpay, the
 * Google web client used for Gmail), free scans per user, and the business details printed on GST invoices.
 * Each section has an anchor (#api-keys, #free-scans, #invoices) so other pages can link straight to it.
 */
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { ApiKeysCard } from "./ApiKeysCard";
import { CreditAlertsCard } from "./CreditAlertsCard";
import { RemindersCard } from "./RemindersCard";
import { SecurityCard } from "./SecurityCard";
import { type InvoiceSettings, Expired, api, useAdmin, can } from "./client";
import { Dialog, type DialogSpec } from "./Dialog";

type Billing = { settings: { freeScans: number }; paymentsEnabled: boolean; invoice: InvoiceSettings };

const SECTIONS = [
  { id: "api-keys", label: "API keys" },
  { id: "reminders", label: "Reminders" },
  { id: "credit-alerts", label: "Low-credit alerts" },
  { id: "free-scans", label: "Free scans" },
  { id: "invoices", label: "GST invoices" },
  { id: "security", label: "Security" },
];

export default function SettingsView() {
  const { me, onExpired } = useAdmin();
  const canEdit = can(me, "settings", "edit");
  const [data, setData] = useState<Billing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingInvoice, setEditingInvoice] = useState(false);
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
  const load = useCallback(() => act(async () => setData(await api<Billing>("GET", "/admin/api/billing"))), [act]);
  useEffect(() => {
    load();
  }, [load]);

  // Opened with #api-keys (or another section): scroll to it once the page has loaded.
  useEffect(() => {
    if (!data || !window.location.hash) return;
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [data]);

  const editFreeScans = () =>
    setDialog({
      title: "Free scans",
      message: "How many scans every user gets before they need a plan. Changing it applies to existing users too.",
      confirmLabel: "Save",
      input: { label: "Free scans per user", initial: String(data?.settings.freeScans ?? 10) },
      onConfirm: async (v) => {
        const n = Number(v.trim());
        if (!Number.isInteger(n) || n < 0 || n > 1000) return "Enter a whole number from 0 to 1000.";
        await act(async () => {
          await api("PATCH", "/admin/api/billing", { freeScans: n });
          await load();
        });
      },
    });

  return (
    <section>
      <div className="head">
        <div>
          <h1>Settings</h1>
          <p className="muted">Used across the whole app: API keys, free scans and GST invoice details.</p>
        </div>
      </div>
      <nav className="chips" aria-label="Settings sections">
        {SECTIONS.filter((s) => me.admin || s.id !== "security").map((s) => (
          <a key={s.id} className="chip" href={`#${s.id}`}>
            {s.label}
          </a>
        ))}
      </nav>
      {error && <p className="error">{error}</p>}

      <div id="api-keys" className="settings-section">
        <ApiKeysCard onExpired={onExpired} />
      </div>

      <div id="reminders" className="settings-section">
        <RemindersCard onExpired={onExpired} />
      </div>

      <div id="credit-alerts" className="settings-section">
        <CreditAlertsCard onExpired={onExpired} />
      </div>

      {!data && !error && <p className="center">Loading…</p>}
      {data && (
        <>
          <div id="free-scans" className="card free-row settings-section">
            <div>
              <h2>Free scans</h2>
              <p className="muted">
                Every user gets <strong>{data.settings.freeScans}</strong> free scans when they sign up. After that, they need a plan.
              </p>
            </div>
            {canEdit && <button onClick={editFreeScans}>Change</button>}
          </div>

          <div id="invoices" className="settings-section">
            {editingInvoice ? (
              <InvoiceForm
                initial={data.invoice}
                onCancel={() => setEditingInvoice(false)}
                onSaved={async () => {
                  setEditingInvoice(false);
                  await load();
                }}
                onExpired={onExpired}
              />
            ) : (
              <div className={data.invoice.ready ? "card free-row" : "card free-row notice"}>
                <div>
                  <h2>GST invoices</h2>
                  {data.invoice.ready ? (
                    <p className="muted">
                      {data.invoice.legalName} · GSTIN {data.invoice.gstin}
                      {data.invoice.state && ` · ${data.invoice.state.name}`} · SAC {data.invoice.sac} · numbers like{" "}
                      <strong>{data.invoice.prefix}/26-27/0001</strong>. Buyers download theirs from Purchase history in the app.
                    </p>
                  ) : (
                    <p className="muted">
                      <strong>Not set up.</strong> Add your business&apos;s legal name, address and GSTIN so buyers can download GST invoices.
                      Purchases already get invoice numbers.
                    </p>
                  )}
                </div>
                {canEdit && (
                  <button className={data.invoice.ready ? "" : "primary"} onClick={() => setEditingInvoice(true)}>
                    {data.invoice.ready ? "Edit" : "Set up"}
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      )}
      {me.admin && (
        <div id="security" className="settings-section">
          <SecurityCard onExpired={onExpired} />
        </div>
      )}
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </section>
  );
}

/** The seller's details printed on GST invoices. */
function InvoiceForm({
  initial,
  onCancel,
  onSaved,
  onExpired,
}: {
  initial: InvoiceSettings;
  onCancel: () => void;
  onSaved: () => void;
  onExpired: (message: string) => void;
}) {
  const [legalName, setLegalName] = useState(initial.legalName ?? "");
  const [address, setAddress] = useState(initial.address ?? "");
  const [gstin, setGstin] = useState(initial.gstin ?? "");
  const [sac, setSac] = useState(initial.sac ?? "");
  const [email, setEmail] = useState(initial.email ?? "");
  const [phone, setPhone] = useState(initial.phone ?? "");
  const [prefix, setPrefix] = useState(initial.prefix ?? "NC");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api("PUT", "/admin/api/billing/invoice", {
        legalName: legalName.trim(),
        address: address.trim(),
        gstin: gstin.trim().toUpperCase(),
        sac: sac.trim(),
        email: email.trim(),
        phone: phone.trim(),
        prefix: prefix.trim().toUpperCase(),
      });
      onSaved();
    } catch (err) {
      if (err instanceof Expired) onExpired(err.message);
      else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>GST invoice details</h2>
      <p className="muted">
        Printed on every invoice. Invoices already downloaded keep the details they were issued with. Check the SAC code with your CA.
      </p>
      <div className="grid">
        <label>
          Legal business name
          <input required maxLength={120} value={legalName} onChange={(e) => setLegalName(e.target.value)} />
        </label>
        <label>
          GSTIN
          <input
            required
            maxLength={15}
            placeholder="24ABCDE1234F1Z5"
            value={gstin}
            onChange={(e) => setGstin(e.target.value.toUpperCase())}
            style={{ textTransform: "uppercase" }}
          />
          <span className="hint">Your state is taken from its first two digits.</span>
        </label>
        <label>
          SAC code
          <input required inputMode="numeric" maxLength={8} placeholder="e.g. 998314" value={sac} onChange={(e) => setSac(e.target.value)} />
        </label>
        <label>
          Invoice number prefix
          <input required maxLength={4} value={prefix} onChange={(e) => setPrefix(e.target.value.toUpperCase())} />
          <span className="hint">
            Numbers look like {prefix.trim().toUpperCase() || "NC"}/26-27/0001 and restart every April. Changing it applies to new invoices.
          </span>
        </label>
        <label>
          Billing email (optional)
          <input type="email" maxLength={100} value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Phone (optional)
          <input maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
      </div>
      <label>
        Registered address
        <textarea required rows={3} maxLength={300} value={address} onChange={(e) => setAddress(e.target.value)} />
      </label>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button className="primary" type="submit" disabled={busy}>
          Save invoice details
        </button>
        <button type="button" className="link" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

