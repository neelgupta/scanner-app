"use client";

/**
 * Email → Logs: every attempt (sent or failed), newest first, with filters and CSV export. A failed email can be
 * previewed and sent again (a new row, linked to the old one). Above it: emails waiting for their time.
 */
import { SearchSelect } from "./SearchSelect";
import { useCallback, useEffect, useState } from "react";
import { CATEGORIES, categoryLabel } from "@/lib/mailShared";
import { Expired, api, readToken } from "./client";
import { Dialog, type DialogSpec } from "./Dialog";
import { Pages } from "./Pages";
import Link from "next/link";
import { EmailFrame, EmailHeader, type MailLog, type Scheduled, fmtDateTime, useEmailPerms, useFail } from "./emailClient";

type Page = { logs: MailLog[]; total: number; counts: { sent: number; failed: number } };
type Filters = { status: "" | "sent" | "failed"; category: string; q: string; from: string; to: string };
const PAGE = 50;

const query = (f: Filters, offset?: number) => {
  const p = new URLSearchParams();
  if (f.status) p.set("status", f.status);
  if (f.category) p.set("category", f.category);
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (offset !== undefined) {
    p.set("limit", String(PAGE));
    p.set("offset", String(offset));
  }
  return p.toString();
};

export default function EmailLogsView() {
  const fail = useFail();
  const perm = useEmailPerms();
  const [filters, setFilters] = useState<Filters>({ status: "", category: "", q: "", from: "", to: "" });
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<Page | null>(null);
  const [scheduled, setScheduled] = useState<Scheduled[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<MailLog | null>(null);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    try {
      const [p, s] = await Promise.all([
        api<Page>("GET", `/admin/api/email-logs?${query(filters, offset)}`),
        api<{ scheduled: Scheduled[] }>("GET", "/admin/api/email-scheduled"),
      ]);
      setPage(p);
      setScheduled(s.scheduled);
      setError(null);
    } catch (e) {
      setError(fail(e));
    }
  }, [filters, offset, fail]);

  useEffect(() => {
    void load();
  }, [load]);

  // Typing in the search waits a moment before asking the server.
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((f) => (f.q === search ? f : { ...f, q: search }));
      setOffset(0);
    }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const setF = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setOffset(0);
  };

  async function exportCsv() {
    setExporting(true);
    try {
      const t = readToken();
      const res = await fetch(`/admin/api/email-logs/export?${query(filters)}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} });
      if (res.status === 401) throw new Expired("Your login has expired. Please log in again.");
      if (!res.ok) throw new Error(`Couldn't export (${res.status}).`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `email-logs-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(fail(e));
    } finally {
      setExporting(false);
    }
  }

  function cancel(s: Scheduled) {
    setDialog({
      title: "Cancel this email?",
      message: `“${s.subject}” to ${s.to} won't be sent.`,
      confirmLabel: "Cancel email",
      danger: true,
      onConfirm: async () => {
        try {
          await api("DELETE", `/admin/api/email-scheduled/${s.id}`);
          await load();
        } catch (e) {
          return fail(e);
        }
      },
    });
  }

  const total = page ? page.counts.sent + page.counts.failed : 0;

  return (
    <>
      {perm.all ? (
        <EmailHeader title="Email logs" sub="Every email NoKard tried to send: one row per attempt. Failed ones can be sent again." />
      ) : (
        <>
          <EmailHeader
            title="Emails from NoKard"
            sub="Emails NoKard sent to you: welcome, plan bought or ending, password reset and announcements."
          />
          <p className="muted small-line">
            The follow-up emails you send from your own Gmail are under <Link href="/admin/my-email/sent">Email › Logs</Link>.
          </p>
        </>
      )}
      {error && <p className="error">{error}</p>}

      {scheduled && scheduled.length > 0 && (
        <>
          <h2 className="section-title">
            Waiting to send <span className="tab-count">{scheduled.length}</span>
          </h2>
          <section className="card list">
            <table>
              <thead>
                <tr>
                  <th>Sends at</th>
                  <th>To</th>
                  <th>Category</th>
                  <th>Subject</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {scheduled.map((s) => (
                  <tr key={s.id}>
                    <td>{fmtDateTime(s.sendAt)}</td>
                    <td>{s.to}</td>
                    <td>{categoryLabel(s.eventType)}</td>
                    <td>{s.subject}</td>
                    <td className="menu-cell">
                      {s.status === "pending" ? (
                        perm.del && (
                          <button className="danger" onClick={() => cancel(s)}>
                            Cancel
                          </button>
                        )
                      ) : (
                        <span className="muted">Sending…</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      <div className="tabs" role="tablist" aria-label="Status">
        {([
          ["", "All", total],
          ["sent", "Sent", page?.counts.sent ?? 0],
          ["failed", "Failed", page?.counts.failed ?? 0],
        ] as const).map(([v, label, n]) => (
          <button key={v} role="tab" aria-selected={filters.status === v} className={filters.status === v ? "tab on" : "tab"} onClick={() => setF({ status: v })}>
            {label} <span className="tab-count">{n}</span>
          </button>
        ))}
      </div>
      <div className="toolbar">
        <div className="search">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input placeholder="Search address, subject or username" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search" />
        </div>
        <SearchSelect
          label="Category"
          allLabel="All categories"
          placeholder="Search categories…"
          value={filters.category}
          options={CATEGORIES.map((c) => ({ value: c.value, label: `${c.group === "auto" ? "⚡ " : ""}${c.label}`, sub: c.group === "auto" ? "Automatic" : "Sent by hand" }))}
          onChange={(v) => setF({ category: v })}
        />
        <div className="date-pair">
          <label>
            From
            <input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setF({ from: e.target.value })} />
          </label>
          <span aria-hidden="true">–</span>
          <label>
            To
            <input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setF({ to: e.target.value })} />
          </label>
        </div>
        <button onClick={exportCsv} disabled={exporting || !page?.total}>
          {exporting ? "Exporting…" : "Export CSV"}
        </button>
      </div>

      <section className="card list">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Status</th>
              <th>To</th>
              <th>Category</th>
              <th>Subject</th>
              <th>From</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {!page && (
              <tr>
                <td colSpan={7} className="empty-row">
                  Loading…
                </td>
              </tr>
            )}
            {page && !page.logs.length && (
              <tr>
                <td colSpan={7} className="empty-row">
                  No emails{filters.status || filters.category || filters.q || filters.from || filters.to ? " match these filters" : " yet"}.
                </td>
              </tr>
            )}
            {page?.logs.map((l) => (
              <tr key={l.id}>
                <td>{fmtDateTime(l.sentAt)}</td>
                <td>
                  <span className={l.status === "sent" ? "badge green" : "badge red"}>{l.status.toUpperCase()}</span>
                  {l.resentAt && (
                    <div className="name" style={{ marginTop: 4 }}>
                      Sent again
                    </div>
                  )}
                  {l.resentFromLogId && (
                    <div className="name" style={{ marginTop: 4 }}>
                      A resend
                    </div>
                  )}
                </td>
                <td>
                  {l.to}
                  {l.username && <div className="name">{l.username}</div>}
                </td>
                <td>{categoryLabel(l.eventType)}</td>
                <td>
                  {l.subject}
                  {l.error && <div className="small-error">{l.error}</div>}
                </td>
                <td>
                  {l.mailAccountLabel ?? <span className="muted">—</span>}
                  {l.mailAccountFromEmail && <div className="name">{l.mailAccountFromEmail}</div>}
                </td>
                <td className="menu-cell">
                  <button onClick={() => setOpen(l)}>{l.status === "failed" ? "View" : "Details"}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {page && page.total > PAGE && (
          <div className="pager">
            <span className="muted">
              {offset + 1}–{Math.min(offset + PAGE, page.total)} of {page.total}
            </span>
            <Pages page={offset / PAGE + 1} count={Math.ceil(page.total / PAGE)} onPage={(pg) => setOffset((pg - 1) * PAGE)} />
          </div>
        )}
      </section>
      {open && (
        <LogDialog
          log={open}
          onClose={() => setOpen(null)}
          onResent={() => {
            setOpen(null);
            void load();
          }}
        />
      )}
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

type Preview = { log: MailLog; html: string | null; cc: string | null; bcc: string | null; attachments: string[] };

function LogDialog({ log, onClose, onResent }: { log: MailLog; onClose: () => void; onResent: () => void }) {
  const fail = useFail();
  const perm = useEmailPerms();
  const [p, setP] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Preview>("GET", `/admin/api/email-logs/${log.id}/resend-preview`).then(setP, (e) => setError(fail(e)));
  }, [log.id, fail]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function resend() {
    setBusy(true);
    setError(null);
    try {
      await api("POST", `/admin/api/email-logs/${log.id}/resend`);
      onResent();
    } catch (e) {
      setError(fail(e));
    } finally {
      setBusy(false);
    }
  }

  const canResend = log.status === "failed" && log.hasResendPayload && !log.resentLogId;
  const row = (k: string, v: string | null | undefined) =>
    v ? (
      <>
        <dt>{k}</dt>
        <dd>{v}</dd>
      </>
    ) : null;

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="dialog wide" role="dialog" aria-modal="true" aria-labelledby="log-title">
        <h2 id="log-title">{log.subject}</h2>
        <dl className="facts">
          {row("Status", log.status === "sent" ? "Sent" : "Failed")}
          {row("Time", fmtDateTime(log.sentAt))}
          {row("To", log.to)}
          {row("CC", p?.cc)}
          {row("BCC", p?.bcc)}
          {row("Category", categoryLabel(log.eventType))}
          {row("From", log.mailAccountLabel ? `${log.mailAccountLabel} (${log.mailAccountFromEmail ?? ""})` : null)}
          {row("User", log.username)}
          {row("Sent by", log.sentBy)}
          {row("Files", p?.attachments.join(", "))}
          {row("Message ID", log.messageId)}
          {row("Error", log.error)}
          {row("Sent again", log.resentAt ? fmtDateTime(log.resentAt) : null)}
        </dl>
        {p?.html && <EmailFrame html={p.html} title="The email" height="50vh" />}
        {log.status === "failed" && !log.hasResendPayload && (
          <p className="muted">Its content wasn&apos;t kept (its files were over 8 MB), so it can&apos;t be sent again from here.</p>
        )}
        {log.status === "sent" && <p className="muted small-line">The content of sent emails isn&apos;t kept; only failed ones can be viewed and sent again.</p>}
        {error && <p className="error">{error}</p>}
        <div className="dialog-actions">
          <button onClick={onClose} disabled={busy}>
            Close
          </button>
          {canResend && perm.edit && (
            <button className="primary" onClick={resend} disabled={busy}>
              {busy ? "Sending…" : "Send again"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
