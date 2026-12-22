"use client";

/**
 * One user, everything the admin can see: profile, plan, activity (last 30 days and totals), AI usage and payments.
 * Also the cards they saved, and whether each is in their Google Sheet yet (synced) or only on our server.
 */
import { SearchSelect } from "./SearchSelect";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { DEFAULT_RANGE, DateFilter, longDay, rangeFromParams } from "./DateRange";
import { Avatar } from "./UsersView";
import { type Payment, type PlanStatus, Expired, api, fmtDate, rupees, timeAgo, useAdmin, can } from "./client";

type Day = { date: string; scans: number; scanErrors: number; drafts: number; logins: number };
type Sums = { calls: number; errors: number; cost: number; pages: number; images: number; input_tokens: number; output_tokens: number; avg_ms: number };
type Call = {
  id: string;
  at: string;
  purpose: string;
  provider: string;
  model: string;
  pages: number;
  images: number;
  input_tokens: number;
  output_tokens: number;
  duration_ms: number;
  ok: boolean;
  error: string | null;
  cost_usd: number | null;
};
type Detail = {
  user: {
    id: string;
    username: string;
    name: string | null;
    email: string | null;
    phone: string | null;
    admin: boolean;
    roleId: string | null;
    created: string;
    passwordChanged: string | null;
    google: boolean;
    photoUrl: string | null;
    removedAt: string | null;
    deletedByUser?: boolean;
  };
  activity: {
    lastSeen: string | null;
    lastLogin: string | null;
    lastScan: string | null;
    totalScans: number;
    inRange: { scans: number; scanErrors: number; drafts: number; logins: number };
    days: Day[];
  };
  plan: {
    status: PlanStatus;
    freeUsed: number;
    subscription: { planName: string; startedAt: string; expiresAt: string; scanLimit: number | null; scansUsed: number; source: string } | null;
  } | null;
  ai: {
    totals: Sums;
    byModel: (Sums & { provider: string; model: string })[];
    byPurpose: (Sums & { purpose: string })[];
    recent: Call[];
    usdToInr: number;
  };
  payments: (Payment & { invoiceUrl: string | null })[];
  cards: {
    counts: { total: number; synced: number; notSynced: number; deleted: number; scanned: number };
    list: SavedCard[];
  };
  range: { from: string; to: string; earliest: string; days: number };
};

type SavedCard = {
  id: string;
  created: string;
  record: Record<string, string | null>;
  drive: "synced" | "not_synced";
  syncedAt: string | null;
  deletedAt: string | null;
  savedAt: string | null;
};

const PROVIDER: Record<string, string> = { "azure-ocr": "Azure OCR", openai: "OpenAI", gemini: "Google Gemini" };
const PURPOSE: Record<string, string> = { scan: "Card scan", draft: "Follow-up draft", search: "AI search", ask: "Ask Nitya" };
const STATUS: Record<string, string> = { paid: "Paid", created: "Waiting", expired: "Not paid", failed: "Failed" };
const n = (v: number) => v.toLocaleString("en-IN");
const shortDay = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export default function UserDetailView({ username }: { username: string }) {
  const { me, onExpired } = useAdmin();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const range = rangeFromParams(new URLSearchParams(params.toString()));
  const provider = params.get("provider") ?? "";
  const purpose = params.get("purpose") ?? "";
  const status = params.get("status") ?? "";
  const drive = params.get("drive") ?? "";
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Filters live in the address, so a filtered view can be bookmarked. */
  const setParams = (changes: Record<string, string | null>) => {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (!v) q.delete(k);
      else q.set(k, v);
    }
    if (q.get("range") === DEFAULT_RANGE) q.delete("range");
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const setRange = (next: { key: string; from?: string; to?: string }) =>
    next.key === "custom"
      ? setParams({ range: "custom", from: next.from!, to: next.to! })
      : setParams({ range: next.key, from: null, to: null });

  const load = useCallback(async () => {
    try {
      const q = new URLSearchParams({ from: range.from, to: range.to });
      if (provider) q.set("provider", provider);
      if (purpose) q.set("purpose", purpose);
      if (status) q.set("status", status);
      if (drive) q.set("drive", drive);
      setData(await api<Detail>("GET", `/admin/api/users/${encodeURIComponent(username)}?${q}`));
    } catch (e) {
      if (e instanceof Expired) onExpired(e.message);
      else setError((e as Error).message);
    }
  }, [onExpired, username, range.from, range.to, provider, purpose, status, drive]);

  useEffect(() => {
    load();
  }, [load]);

  if (!data)
    return (
      <section>
        <Link href="/admin/users" className="back-link">
          ← Users
        </Link>
        {error ? <p className="error">{error}</p> : <p className="center">Loading…</p>}
      </section>
    );

  const { user: u, activity: a, plan, ai, payments, cards } = data;
  const inr = (usd: number) => `₹${(usd * ai.usdToInr).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const paid = payments.filter((p) => p.status === "paid");
  const maxScans = Math.max(1, ...a.days.map((d) => d.scans));

  return (
    <section className="user-detail">
      <Link href="/admin/users" className="back-link">
        ← Users
      </Link>

      {u.removedAt && u.deletedByUser && (
        <div className="card notice removed-notice">
          <div>
            <strong>Deleted by the user on {fmtDate(u.removedAt)}.</strong> Their cards, emails, chats and personal details
            were erased and the account can&apos;t be restored. Payments and invoices are kept.
          </div>
        </div>
      )}
      {u.removedAt && !u.deletedByUser && (
        <div className="card notice removed-notice">
          <div>
            <strong>Removed on {fmtDate(u.removedAt)}.</strong> They can't log in. Everything below is kept, and counts in the
            Dashboard and AI usage totals.
          </div>
          {can(me, "users", "delete") && (
            <button
              className="primary"
              onClick={async () => {
                try {
                  await api("POST", `/admin/api/users/${encodeURIComponent(u.username)}`);
                  await load();
                } catch (e) {
                  if (e instanceof Expired) onExpired(e.message);
                  else setError((e as Error).message);
                }
              }}
            >
              Restore user
            </button>
          )}
        </div>
      )}
      {error && <p className="error">{error}</p>}

      {/* Profile */}
      <div className="card profile-card">
        <Avatar user={{ username: u.username, name: u.name ?? undefined, photoUrl: u.photoUrl }} size={84} />
        <div className="profile-main">
          <h1>{u.name || u.username}</h1>
          <p className="muted">
            @{u.username}
            {u.admin && <span className="badge admin">ADMIN</span>}
            {u.google && <span className="badge google">GOOGLE</span>}
          </p>
          <div className="profile-facts">
            <Fact label="Email" value={u.email} />
            <Fact label="Mobile" value={u.phone} />
            <Fact label="Joined" value={fmtDate(u.created)} />
            <Fact label="Last active" value={a.lastSeen ? timeAgo(a.lastSeen) : "Never"} />
            <Fact label="Last login" value={a.lastLogin ? timeAgo(a.lastLogin) : "—"} />
            <Fact label="Sign-in" value={u.google ? "Google or password" : "Password"} />
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="toolbar ai-toolbar">
        <DateFilter range={range} earliest={data.range.earliest} onChange={setRange} />
        <span className="muted range-text">
          {data.range.from === data.range.to ? longDay(data.range.from) : `${longDay(data.range.from)} – ${longDay(data.range.to)}`}
        </span>
        <SearchSelect
          label="AI service"
          allLabel="All AI services"
          placeholder="Search services…"
          value={provider}
          options={[
            { value: "azure-ocr", label: "Azure OCR" },
            { value: "openai", label: "OpenAI" },
            { value: "gemini", label: "Google Gemini" },
          ]}
          onChange={(v) => setParams({ provider: v || null })}
        />
        <SearchSelect
          label="AI purpose"
          allLabel="All AI purposes"
          placeholder="Search purposes…"
          value={purpose}
          options={[
            { value: "scan", label: "Card scans" },
            { value: "draft", label: "Follow-up drafts" },
            { value: "search", label: "AI search" },
            { value: "ask", label: "Ask Nitya" },
          ]}
          onChange={(v) => setParams({ purpose: v || null })}
        />
        <SearchSelect
          label="Payment status"
          allLabel="All payments"
          placeholder="Search payment states…"
          value={status}
          options={[
            { value: "paid", label: "Paid" },
            { value: "created", label: "Waiting" },
            { value: "expired", label: "Not paid" },
            { value: "failed", label: "Failed" },
          ]}
          onChange={(v) => setParams({ status: v || null })}
        />
        <SearchSelect
          label="Google Drive"
          allLabel="All cards"
          placeholder="Search…"
          value={drive}
          options={[
            { value: "synced", label: "Synced to Drive" },
            { value: "not_synced", label: "Not synced" },
          ]}
          onChange={(v) => setParams({ drive: v || null })}
        />
        {(provider || purpose || status || drive || params.get("range")) && (
          <button
            className="link"
            onClick={() => setParams({ provider: null, purpose: null, status: null, drive: null, range: null, from: null, to: null })}
          >
            Clear filters
          </button>
        )}
      </div>

      {/* Numbers */}
      <div className="tiles">
        <Tile label="Cards scanned" value={n(a.totalScans)} sub={a.lastScan ? `last ${timeAgo(a.lastScan)}` : "none yet"} />
        <Tile label="Scans" value={n(a.inRange.scans)} sub={a.inRange.scanErrors ? `${n(a.inRange.scanErrors)} couldn't be read` : range.label} />
        <Tile label="Drafts" value={n(a.inRange.drafts)} sub={range.label} />
        <Tile label="Logins" value={n(a.inRange.logins)} sub={range.label} />
        <Tile label="AI cost" value={inr(ai.totals.cost)} sub={`${n(ai.totals.calls)} calls · ${range.label}`} />
        <Tile label="Paid" value={rupees(paid.reduce((s, p) => s + p.total, 0))} sub={`${paid.length} ${paid.length === 1 ? "purchase" : "purchases"} · ${range.label}`} />
      </div>

      <div className="ai-grid">
        {/* Plan */}
        <div className="card">
          <h2>Plan</h2>
          {!plan ? (
            <p className="muted">Admins don't need a plan.</p>
          ) : plan.status.unlimited ? (
            <>
              <p className="plan-name">
                <strong>Unlimited account</strong>
              </p>
              <p className="muted">Scans without limits. The app shows them nothing about plans, scan limits or payments. Change it from the Users list.</p>
            </>
          ) : plan.status.state === "active" && plan.subscription ? (
            <>
              <p className="plan-name">
                <strong>{plan.subscription.planName}</strong>
                {plan.status.limitReached && <span className="badge warn">OVER FAIR USE</span>}
              </p>
              <p className="muted">
                {n(plan.subscription.scansUsed)}
                {plan.subscription.scanLimit === null ? " scans used · no limit" : ` of ${n(plan.subscription.scanLimit)} scans used (fair use)`}
              </p>
              <p className="muted">
                Since {fmtDate(plan.subscription.startedAt)} · until <strong>{fmtDate(plan.subscription.expiresAt)}</strong> ·{" "}
                {plan.subscription.source === "admin" ? "given by an admin" : "bought in the app"}
              </p>
            </>
          ) : plan.status.state === "free" ? (
            <>
              <p className="plan-name">
                <strong>Free scans</strong>
              </p>
              <p className="muted">
                {n(plan.status.scansLeft ?? 0)} of {n(plan.status.freeScans)} left ({n(plan.freeUsed)} used)
              </p>
            </>
          ) : (
            <>
              <p className="plan-name">
                <strong className="bad">{plan.status.reason === "expired" ? "Plan ended" : "Out of free scans"}</strong>
              </p>
              <p className="muted">{plan.status.reason === "expired" && plan.status.expiresAt ? `Ended ${fmtDate(plan.status.expiresAt)}` : "Needs a plan to scan."}</p>
            </>
          )}
        </div>

        {/* Activity */}
        <div className="card">
          <h2>Scans per day</h2>
          <div className="mini-chart" role="img" aria-label={`Scans per day, ${range.label}: ${a.inRange.scans} in total`}>
            {a.days.map((d) => (
              <div key={d.date} className="mini-bar-col" title={`${shortDay(d.date)}: ${d.scans} scans, ${d.drafts} drafts, ${d.logins} logins`}>
                <span className="mini-bar" style={{ height: `${d.scans ? Math.max(6, (d.scans / maxScans) * 100) : 0}%` }} />
              </div>
            ))}
          </div>
          <div className="mini-axis muted">
            <span>{shortDay(a.days[0].date)}</span>
            <span>{a.days.length > 1 ? shortDay(a.days[a.days.length - 1].date) : ""}</span>
          </div>
        </div>
      </div>

      {/* AI usage */}
      <div className="card list">
        <div className="card-head">
          <div>
            <h2>AI usage</h2>
            <p className="muted">
              {n(ai.totals.calls)} calls · {n(ai.totals.input_tokens + ai.totals.output_tokens)} tokens · {n(ai.totals.pages)} OCR pages ·{" "}
              {ai.totals.errors ? <span className="bad">{n(ai.totals.errors)} failed</span> : "none failed"} ·{" "}
              <Link href={`/admin/ai?user=${encodeURIComponent(u.id)}&range=custom&from=${data.range.from}&to=${data.range.to}`}>See on AI usage</Link>
            </p>
          </div>
        </div>
        {ai.totals.calls === 0 ? (
          <p className="muted pad">No AI calls in this range{provider || purpose ? " for these filters" : ""}.</p>
        ) : (
          <>
            <table className="compact">
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Model</th>
                  <th className="num">Calls</th>
                  <th className="num">Tokens in / out</th>
                  <th className="num">Cost</th>
                </tr>
              </thead>
              <tbody>
                {ai.byModel.map((m) => (
                  <tr key={`${m.provider}/${m.model}`}>
                    <td>
                      <span className={`svc svc-${m.provider}`}>{PROVIDER[m.provider] ?? m.provider}</span>
                    </td>
                    <td className="mono">{m.model}</td>
                    <td className="num">{n(m.calls)}</td>
                    <td className="num">{m.input_tokens || m.output_tokens ? `${n(m.input_tokens)} / ${n(m.output_tokens)}` : `${n(m.pages)} pages`}</td>
                    <td className="num">
                      <strong>{inr(m.cost)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h3 className="sub-head">Latest calls</h3>
            <table className="compact ai-calls">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Purpose</th>
                  <th>Service · model</th>
                  <th className="num">Time</th>
                  <th className="num">Cost</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {ai.recent.map((c) => (
                  <tr key={c.id}>
                    <td title={new Date(c.at).toLocaleString()}>{timeAgo(c.at)}</td>
                    <td>{PURPOSE[c.purpose] ?? c.purpose}</td>
                    <td>
                      <span className={`svc svc-${c.provider}`}>{PROVIDER[c.provider] ?? c.provider}</span> <span className="mono">{c.model}</span>
                    </td>
                    <td className="num">{(c.duration_ms / 1000).toFixed(1)} s</td>
                    <td className="num">{c.cost_usd === null ? "—" : inr(c.cost_usd)}</td>
                    <td>
                      {c.ok ? (
                        <span className="pay paid">OK</span>
                      ) : (
                        <span className="pay failed" title={c.error ?? ""}>
                          Failed
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>

      {/* Saved cards */}
      <div className="card list">
        <div className="card-head">
          <h2>Saved cards</h2>
          <span className="card-head-note">
            {n(cards.counts.total)} saved · {n(cards.counts.synced)} synced · {n(cards.counts.notSynced)} not synced
            {cards.counts.scanned ? ` · ${n(cards.counts.scanned)} scanned only` : ""}
            {cards.counts.deleted ? ` · ${n(cards.counts.deleted)} deleted by the user` : ""}
          </span>
        </div>
        {cards.list.length === 0 ? (
          <p className="muted pad">No cards saved in this range{drive ? " with this Drive status" : ""}.</p>
        ) : (
          <table className="compact">
            <thead>
              <tr>
                <th>Saved</th>
                <th>Name</th>
                <th>Business</th>
                <th>Mobile</th>
                <th>Email</th>
                <th>Status</th>
                <th>Google Drive</th>
              </tr>
            </thead>
            <tbody>
              {cards.list.map((c) => (
                <tr key={c.id} className={c.deletedAt ? "muted" : undefined}>
                  <td title={new Date(c.created).toLocaleString()}>{fmtDate(c.created)}</td>
                  <td>
                    <strong>{c.record.Name || "—"}</strong>
                    {c.record.Designation && <div className="name">{c.record.Designation}</div>}
                  </td>
                  <td>{c.record.Business || "—"}</td>
                  <td className="mono">{c.record.Contact1 || c.record.Contact2 || "—"}</td>
                  <td>{c.record.Email1 || c.record.Email2 || "—"}</td>
                  <td>{c.record.Status || "New"}</td>
                  <td>
                    {c.deletedAt ? (
                      <span className="pay" title={`Deleted ${new Date(c.deletedAt).toLocaleString()}`}>Deleted</span>
                    ) : !c.savedAt ? (
                      <span className="pay created" title="Read by the server. Older app versions save it to the user's Sheet themselves.">
                        Scanned
                      </span>
                    ) : c.drive === "synced" ? (
                      <span className="pay paid" title={c.syncedAt ? `Synced ${new Date(c.syncedAt).toLocaleString()}` : undefined}>
                        Synced
                      </span>
                    ) : (
                      <span className="pay created">Not synced</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Payments */}
      <div className="card list">
        <div className="card-head">
          <h2>Payments</h2>
        </div>
        {payments.length === 0 ? (
          <p className="muted pad">No payments in this range{status ? " with this status" : ""}.</p>
        ) : (
          <table className="compact">
            <thead>
              <tr>
                <th>Date</th>
                <th>Plan</th>
                <th className="num">Total</th>
                <th>Status</th>
                <th>Razorpay ID</th>
                <th>Invoice</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id}>
                  <td title={new Date(p.paidAt ?? p.created).toLocaleString()}>{fmtDate(p.paidAt ?? p.created)}</td>
                  <td>{p.planName}</td>
                  <td className="num">
                    <strong>{rupees(p.total)}</strong>
                  </td>
                  <td>
                    <span className={`pay ${p.status}`}>{STATUS[p.status] ?? p.status}</span>
                  </td>
                  <td className="mono">{p.providerPaymentId ?? "—"}</td>
                  <td>
                    {p.invoiceUrl ? (
                      <a href={p.invoiceUrl} target="_blank" rel="noreferrer">
                        {p.invoiceNo}
                      </a>
                    ) : (
                      <span className="muted">{p.invoiceNo ?? "—"}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="muted small">
        Every card the user scans is kept on our server (photos too). Saved cards that are synced are also in their own
        Google Sheet; not synced ones go there once they connect Google Drive. &quot;Scanned&quot; cards were read but not
        marked saved: older app versions save them to the Sheet themselves.
        Cards from before the server kept them are only in the user&apos;s Sheet.
      </p>
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="fact">
      <span className="fact-label">{label}</span>
      <span className="fact-value">{value || "—"}</span>
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {sub && <div className="tile-sub">{sub}</div>}
    </div>
  );
}
