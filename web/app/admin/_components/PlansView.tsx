"use client";

/** Plans page: free scans, subscription plans (add, edit, hide, delete), GST invoice details, payments and revenue. */
import { ICON, Svg } from "./emailClient";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { type AdminPlan, type InvoiceSettings, type Payment, Expired, api, rupees, timeAgo, useAdmin, can } from "./client";
import { csvTime, downloadCsv } from "./csv";
import Link from "next/link";
import { Dialog, type DialogSpec } from "./Dialog";
import { Pages } from "./Pages";
import { RowMenu } from "./RowMenu";

type Billing = {
  settings: { freeScans: number };
  paymentsEnabled: boolean;
  plans: AdminPlan[];
  payments: Payment[];
  invoice: InvoiceSettings;
  totals: { revenue: number; gst: number; paidCount: number; activeSubscribers: number; outOfScans: number };
};

type Tab = "plans" | "payments";
const TABS: Tab[] = ["plans", "payments"];

const STATUS_LABEL: Record<Payment["status"], string> = { paid: "Paid", created: "Waiting", expired: "Not paid", failed: "Failed" };

/** Payments per page. */
const PAY_PAGE = 25;

export default function PlansView() {
  const { me, onExpired } = useAdmin();
  const [data, setData] = useState<Billing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminPlan | "new" | null>(null);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  // The open tab, kept in the address (#payments) so a refresh stays on it.
  const [tab, setTab] = useState<Tab>("plans");
  const [payPage, setPayPage] = useState(1);
  useEffect(() => {
    const read = () => {
      // Settings used to be a tab here: old links go to the Settings page.
      if (window.location.hash === "#settings") return void window.location.replace("/admin/settings");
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

  // The page stays put when the list reloads (after a refund or change); it only moves back if that page is gone.
  const payPages = Math.max(Math.ceil((data?.payments.length ?? 0) / PAY_PAGE), 1);
  const payShown = Math.min(payPage, payPages);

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
        {tab === "plans" && can(me, "plans", "create") && (
          <button className="primary btn-icon" onClick={() => setEditing("new")}>
            <Svg d={ICON.plus} /> Add plan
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
              <Link className="link" href="/admin/settings#api-keys">
                Settings → API keys
              </Link>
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
              ] as const
            ).map(([id, label, count]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "tab on" : "tab"} onClick={() => open(id)}>
                {label}
                <span className="tab-count">{count}</span>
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
                  {can(me, "plans", "create") && (
                    <button className="primary" onClick={() => setEditing("new")}>
                      + Add plan
                    </button>
                  )}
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
                            ...(can(me, "plans", "edit")
                              ? [
                                  { label: "Edit", onSelect: () => setEditing(p) },
                                  { label: p.active ? "Hide from app" : "Show in app", onSelect: () => toggle(p) },
                                ]
                              : []),
                            ...(can(me, "plans", "delete") ? [{ label: "Delete plan", onSelect: () => remove(p), danger: true }] : []),
                          ]}
                        />
                      </div>
                    </div>
                    <p className="muted plan-desc">{p.description}</p>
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
                    <p className="muted small-line plan-foot">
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
                  {data.payments.slice((payShown - 1) * PAY_PAGE, payShown * PAY_PAGE).map((p) => (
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
              {data.payments.length > PAY_PAGE && (
                <div className="pager">
                  <span className="muted">
                    {(payShown - 1) * PAY_PAGE + 1}–{Math.min(payShown * PAY_PAGE, data.payments.length)} of {data.payments.length} payments
                  </span>
                  <Pages page={payShown} count={payPages} onPage={setPayPage} />
                </div>
              )}
            </div>
          )}

        </>
      )}
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </section>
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
