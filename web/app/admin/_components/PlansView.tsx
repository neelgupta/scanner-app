"use client";

/** Plans page: free scans, subscription plans (add, edit, hide, delete), GST invoice details, payments and revenue. */
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { type AdminPlan, type InvoiceSettings, type Payment, Expired, api, rupees, timeAgo, useAdmin } from "./client";
import { csvTime, downloadCsv } from "./csv";
import { ApiKeysCard } from "./ApiKeysCard";
import { Dialog, type DialogSpec } from "./Dialog";
import { RowMenu } from "./RowMenu";

type Billing = {
  settings: { freeScans: number };
  paymentsEnabled: boolean;
  plans: AdminPlan[];
  payments: Payment[];
  invoice: InvoiceSettings;
  totals: { revenue: number; gst: number; paidCount: number; activeSubscribers: number; outOfScans: number };
};

type Tab = "plans" | "payments" | "settings";
const TABS: Tab[] = ["plans", "payments", "settings"];

const STATUS_LABEL: Record<Payment["status"], string> = { paid: "Paid", created: "Waiting", expired: "Not paid", failed: "Failed" };

export default function PlansView() {
  const { onExpired } = useAdmin();
  const [data, setData] = useState<Billing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminPlan | "new" | null>(null);
  const [editingInvoice, setEditingInvoice] = useState(false);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  // The open tab, kept in the address (#payments) so a refresh stays on it.
  const [tab, setTab] = useState<Tab>("plans");
  useEffect(() => {
    const read = () => {
      const h = window.location.hash.slice(1) as Tab;
      setTab(TABS.includes(h) ? h : "plans");
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const open = (t: Tab) => {
    setTab(t);
    window.history.replaceState(null, "", t === "plans" ? window.location.pathname : `#${t}`);
  };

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

  const path = (p: AdminPlan) => `/admin/api/plans/${encodeURIComponent(p.id)}`;

  const toggle = (p: AdminPlan) =>
    act(async () => {
      await api("PATCH", path(p), { active: !p.active });
      await load();
    });

  const remove = (p: AdminPlan) =>
    setDialog({
      title: `Delete the ${p.name} plan?`,
      message: "It's removed for good. Plans someone has already bought can't be deleted; hide them instead.",
      confirmLabel: "Delete plan",
      danger: true,
      onConfirm: async () => {
        await act(async () => {
          await api("DELETE", path(p));
          await load();
        });
      },
    });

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

  const exportPayments = () => {
    if (!data) return;
    downloadCsv("nokard-payments.csv", [
      ["Date", "Username", "Plan", "Amount (₹)", "GST (₹)", "Total (₹)", "Status", "Razorpay payment ID", "Invoice no.", "Our reference"],
      ...data.payments.map((p) => [
        csvTime(p.paidAt ?? p.created),
        p.username,
        p.planName,
        p.amount / 100,
        p.gst / 100,
        p.total / 100,
        STATUS_LABEL[p.status],
        p.providerPaymentId ?? "",
        p.invoiceNo ?? "",
        p.id,
      ]),
    ]);
  };

  return (
    <section>
      <div className="head">
        <div>
          <h1>Plans</h1>
          <p className="muted">What users can buy in the app after their free scans.</p>
        </div>
        {tab === "plans" && (
          <button className="primary" onClick={() => setEditing("new")}>
            + Add plan
          </button>
        )}
      </div>

      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="center">Loading…</p>}

      {data && (
        <>
          {!data.paymentsEnabled && (
            <div className="card notice">
              <strong>Online payment is off.</strong> Users can see the plans but can't pay in the app yet. Add the Razorpay keys under{" "}
              <button className="link" style={{ padding: 0 }} onClick={() => open("settings")}>
                Settings → API keys
              </button>
              . Until then you can give a plan from the Users page.
            </div>
          )}

          <div className="tiles">
            <Tile label="On a plan now" value={String(data.totals.activeSubscribers)} />
            <Tile label="Revenue (incl. GST)" value={rupees(data.totals.revenue)} sub={`${data.totals.paidCount} payments`} />
            <Tile label="GST collected" value={rupees(data.totals.gst)} />
            <Tile label="Out of scans" value={String(data.totals.outOfScans)} sub="users who need a plan" />
          </div>

          <div className="tabs" role="tablist" aria-label="Plans sections">
            {(
              [
                ["plans", "Plans", data.plans.length],
                ["payments", "Payments", data.payments.length],
                ["settings", "Settings", null],
              ] as const
            ).map(([id, label, count]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "tab on" : "tab"} onClick={() => open(id)}>
                {label}
                {count !== null && <span className="tab-count">{count}</span>}
                {id === "settings" && (!data.invoice.ready || !data.paymentsEnabled) && (
                  <span className="tab-dot" title={!data.paymentsEnabled ? "Razorpay keys aren't set" : "GST invoices aren't set up"} />
                )}
              </button>
            ))}
          </div>

          {tab === "plans" && (
            <>
              {editing && (
                <PlanForm
                  plan={editing === "new" ? null : editing}
                  onCancel={() => setEditing(null)}
                  onSaved={async () => {
                    setEditing(null);
                    await load();
                  }}
                  onExpired={onExpired}
                />
              )}

              {data.plans.length === 0 && !editing && (
                <div className="card empty-plans">
                  <p className="muted">No plans yet. Add one so users can keep scanning after their free scans.</p>
                  <button className="primary" onClick={() => setEditing("new")}>
                    + Add plan
                  </button>
                </div>
              )}

              <div className="plans">
                {data.plans.map((p) => (
                  <article key={p.id} className={p.active ? "card plan" : "card plan hidden"}>
                    <div className="plan-top">
                      <h2>{p.name}</h2>
                      <div className="row">
                        <span className={p.active ? "badge on" : "badge off"}>{p.active ? "IN THE APP" : "HIDDEN"}</span>
                        <RowMenu
                          label={`Actions for ${p.name}`}
                          items={[
                            { label: "Edit", onSelect: () => setEditing(p) },
                            { label: p.active ? "Hide from app" : "Show in app", onSelect: () => toggle(p) },
                            { label: "Delete plan", onSelect: () => remove(p), danger: true },
                          ]}
                        />
                      </div>
                    </div>
                    {p.description && <p className="muted">{p.description}</p>}
                    <div className="price">
                      {rupees(p.price)} <span>+ {p.gstPercent}% GST</span>
                    </div>
                    <p className="muted small-line">
                      {rupees(p.total)} in total · {days(p.durationDays)} · {p.scanLimit === null ? "no scan limit" : `unlimited scans (${p.scanLimit.toLocaleString("en-IN")} fair use)`}
                    </p>
                    {p.features.length > 0 && (
                      <ul className="features">
                        {p.features.map((f) => (
                          <li key={f}>{f}</li>
                        ))}
                      </ul>
                    )}
                    <p className="muted small-line">
                      {p.subscribers} {p.subscribers === 1 ? "user" : "users"} on this plan now
                    </p>
                  </article>
                ))}
              </div>
            </>
          )}

          {tab === "payments" && (
            <div className="card list">
              <div className="card-head">
                <div>
                  <h2>Payments</h2>
                  <p className="muted">Plans bought in the app. Plans you give from the Users page aren't listed.</p>
                </div>
                {data.payments.length > 0 && <button onClick={exportPayments}>Export CSV</button>}
              </div>
              <table className="payments">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>User</th>
                    <th>Plan</th>
                    <th className="num">Amount</th>
                    <th className="num">GST</th>
                    <th className="num">Total</th>
                    <th>Status</th>
                    <th>Razorpay ID</th>
                    <th>Invoice</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {data.payments.length === 0 && (
                    <tr>
                      <td colSpan={10} className="empty-row">
                        No payments yet.
                      </td>
                    </tr>
                  )}
                  {data.payments.map((p) => (
                    <tr key={p.id}>
                      <td title={new Date(p.paidAt ?? p.created).toLocaleString()}>{timeAgo(p.paidAt ?? p.created)}</td>
                      <td>{p.username}</td>
                      <td>{p.planName}</td>
                      <td className="num">{rupees(p.amount)}</td>
                      <td className="num">{rupees(p.gst)}</td>
                      <td className="num">
                        <strong>{rupees(p.total)}</strong>
                      </td>
                      <td>
                        <span className={`pay ${p.status}`}>{STATUS_LABEL[p.status]}</span>
                      </td>
                      <td className="mono">{p.providerPaymentId ?? "—"}</td>
                      <td className="mono">{p.invoiceNo ?? "—"}</td>
                      <td className="menu-cell">
                        <RowMenu
                          label={`Actions for payment ${p.id}`}
                          items={[
                            ...(p.invoiceUrl ? [{ label: "Download invoice", onSelect: () => window.open(p.invoiceUrl!, "_blank") }] : []),
                            ...(p.providerPaymentId ? [{ label: "Copy Razorpay ID", onSelect: () => copy(p.providerPaymentId!) }] : []),
                            ...(p.invoiceNo ? [{ label: "Copy invoice no.", onSelect: () => copy(p.invoiceNo!) }] : []),
                            { label: "Copy order reference", onSelect: () => copy(p.id) },
                          ]}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === "settings" && (
            <>
              <ApiKeysCard onExpired={onExpired} />
              <div className="card free-row">
                <div>
                  <h2>Free scans</h2>
                  <p className="muted">
                    Every user gets <strong>{data.settings.freeScans}</strong> free scans when they sign up. After that, they need a plan.
                  </p>
                </div>
                <button onClick={editFreeScans}>Change</button>
              </div>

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
                        <strong>Not set up.</strong> Add your business's legal name, address and GSTIN so buyers can download GST invoices.
                        Purchases already get invoice numbers.
                      </p>
                    )}
                  </div>
                  <button className={data.invoice.ready ? "" : "primary"} onClick={() => setEditingInvoice(true)}>
                    {data.invoice.ready ? "Edit" : "Set up"}
                  </button>
                </div>
              )}
            </>
          )}
        </>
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

/** Copies text; the browser may refuse outside a secure page, so fall back to a prompt to copy by hand. */
function copy(text: string) {
  navigator.clipboard?.writeText(text).catch(() => window.prompt("Copy:", text)) ?? window.prompt("Copy:", text);
}

const days = (n: number) => (n % 365 === 0 ? `${n / 365} ${n === 365 ? "year" : "years"}` : n % 30 === 0 ? `${n / 30} months` : `${n} days`);

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {sub && <div className="tile-sub">{sub}</div>}
    </div>
  );
}

function PlanForm({
  plan,
  onCancel,
  onSaved,
  onExpired,
}: {
  plan: AdminPlan | null;
  onCancel: () => void;
  onSaved: () => void;
  onExpired: (message: string) => void;
}) {
  const [name, setName] = useState(plan?.name ?? "");
  const [description, setDescription] = useState(plan?.description ?? "");
  const [price, setPrice] = useState(plan ? String(plan.price / 100) : "");
  const [gst, setGst] = useState(plan ? String(plan.gstPercent) : "18");
  const [duration, setDuration] = useState(plan ? String(plan.durationDays) : "365");
  const [unlimited, setUnlimited] = useState(plan ? plan.scanLimit === null : false);
  const [limit, setLimit] = useState(plan?.scanLimit ? String(plan.scanLimit) : "2000");
  const [features, setFeatures] = useState(plan?.features.join("\n") ?? "");
  const [active, setActive] = useState(plan?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pricePaise = Math.round(Number(price) * 100);
  const gstPaise = Math.round((pricePaise * Number(gst)) / 100);
  const valid = Number.isFinite(pricePaise) && pricePaise >= 100 && Number.isFinite(gstPaise);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!valid) return setError("Enter a price of at least ₹1.");
    setBusy(true);
    try {
      const body = {
        name: name.trim(),
        description: description.trim(),
        price: pricePaise,
        gstPercent: Number(gst),
        durationDays: Number(duration),
        scanLimit: unlimited ? null : Number(limit),
        features: features
          .split("\n")
          .map((f) => f.trim())
          .filter(Boolean),
        active,
      };
      if (plan) await api("PATCH", `/admin/api/plans/${encodeURIComponent(plan.id)}`, body);
      else await api("POST", "/admin/api/plans", body);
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
      <h2>{plan ? `Edit ${plan.name}` : "New plan"}</h2>
      {plan && plan.subscribers > 0 && (
        <p className="muted">Users already on this plan keep what they bought. Changes apply to new purchases.</p>
      )}
      <div className="grid">
        <label>
          Plan name
          <input required maxLength={60} placeholder="e.g. Single" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Short description (optional)
          <input maxLength={200} placeholder="e.g. For one person" value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
      </div>
      <div className="grid">
        <label>
          Price before GST (₹)
          <input required type="number" min={1} step="0.01" inputMode="decimal" placeholder="3999" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <label>
          GST (%)
          <input required type="number" min={0} max={50} step="0.01" value={gst} onChange={(e) => setGst(e.target.value)} />
        </label>
        <label>
          Validity (days)
          <input required type="number" min={1} max={3650} step={1} value={duration} onChange={(e) => setDuration(e.target.value)} />
        </label>
        <label>
          Fair-use scan limit
          <input
            type="number"
            min={1}
            step={1}
            required={!unlimited}
            disabled={unlimited}
            value={unlimited ? "" : limit}
            placeholder={unlimited ? "No limit" : ""}
            onChange={(e) => setLimit(e.target.value)}
          />
          <span className="check">
            <input type="checkbox" checked={unlimited} onChange={(e) => setUnlimited(e.target.checked)} /> No limit
          </span>
          <span className="hint">Soft: scanning doesn't stop. Users past it are flagged on the Users page.</span>
        </label>
      </div>
      <p className="price-preview">
        {valid ? (
          <>
            Buyers pay <strong>{rupees(pricePaise + gstPaise)}</strong> ({rupees(pricePaise)} + {rupees(gstPaise)} GST)
          </>
        ) : (
          "Enter a price to see the total with GST."
        )}
      </p>
      <label>
        What's included (one per line, shown in the app)
        <textarea
          rows={6}
          maxLength={2500}
          placeholder={"Unlimited Scans (2,000 soft limit; no daily limit)\nFront and Back Scanning\nGoogle Sheets Sync"}
          value={features}
          onChange={(e) => setFeatures(e.target.value)}
        />
      </label>
      <label className="check">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Offer this plan in the app
      </label>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button className="primary" type="submit" disabled={busy}>
          {plan ? "Save plan" : "Add plan"}
        </button>
        <button type="button" className="link" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
