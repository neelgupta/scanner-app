"use client";

/**
 * Sent emails: the latest template emails (the same list as Sent emails in the app): waiting for an account,
 * scheduled, sent or failed, with how often each button was clicked. Unsent ones can be cancelled.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { timeAgo } from "../../admin/_components/client";
import { Dialog, type DialogSpec } from "../../admin/_components/Dialog";
import { Drawer } from "../../admin/_components/Drawer";
import { fmtDateTime } from "../../admin/_components/emailClient";
import { RowMenu } from "../../admin/_components/RowMenu";
import { type OutboxItem, api, useAct } from "./client";

const STATUS: Record<OutboxItem["status"], { label: string; cls: string }> = {
  waiting_gmail: { label: "Waiting for account", cls: "badge warn-soft" },
  pending: { label: "Scheduled", cls: "badge" },
  sending: { label: "Sending", cls: "badge" },
  sent: { label: "Sent", cls: "badge green" },
  failed: { label: "Failed", cls: "badge red" },
  cancelled: { label: "Cancelled", cls: "badge grey" },
};

const FILTERS = [
  { key: "all", label: "All" },
  { key: "sent", label: "Sent" },
  { key: "waiting", label: "Not sent yet" },
  { key: "failed", label: "Failed" },
  { key: "clicked", label: "Clicked" },
] as const;
type Filter = (typeof FILTERS)[number]["key"];

const clicksOf = (e: OutboxItem) => e.buttons.reduce((n, b) => n + b.clicks, 0);
const unsent = (e: OutboxItem) => ["waiting_gmail", "pending", "failed"].includes(e.status);

function matches(e: OutboxItem, f: Filter) {
  if (f === "sent") return e.status === "sent";
  if (f === "waiting") return ["waiting_gmail", "pending", "sending"].includes(e.status);
  if (f === "failed") return e.status === "failed";
  if (f === "clicked") return clicksOf(e) > 0;
  return true;
}

export default function SentView() {
  const [emails, setEmails] = useState<OutboxItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<OutboxItem | null>(null);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  const act = useAct(setError);

  const load = useCallback(
    () => act(async () => setEmails((await api<{ emails: OutboxItem[] }>("GET", "/email/outbox")).emails)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.key, (emails ?? []).filter((e) => matches(e, f.key)).length])), [emails]);
  const shown = (emails ?? []).filter((e) => matches(e, filter));

  const cancel = (e: OutboxItem) =>
    setDialog({
      title: `Don't send to ${e.toName || e.toEmail}?`,
      message: "This email won't be sent. It stays in the list as cancelled.",
      confirmLabel: "Don't send",
      danger: true,
      onConfirm: async () => {
        await act(async () => {
          await api("DELETE", `/email/outbox/${e.id}`);
          await load();
        });
      },
    });

  return (
    <section>
      <div className="head">
        <div>
          <h1>Sent emails</h1>
          <p className="muted">Your latest template emails, the same as Sent emails in the app.</p>
        </div>
        <button onClick={load}>Refresh</button>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="chips" role="group" aria-label="Filter emails">
        {FILTERS.map((f) => (
          <button key={f.key} className={filter === f.key ? "chip on" : "chip"} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
            {f.label} <span className="chip-count">{counts[f.key] ?? 0}</span>
          </button>
        ))}
      </div>
      <div className="card list">
        <table>
          <thead>
            <tr>
              <th>To</th>
              <th>Template</th>
              <th>Status</th>
              <th>When</th>
              <th className="num">Clicks</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {emails && shown.length === 0 && (
              <tr>
                <td colSpan={6} className="empty-row">
                  {emails.length ? "No emails match." : "No template emails yet. They appear here when you save a card with an email address."}
                </td>
              </tr>
            )}
            {shown.map((e) => {
              const when = e.sentAt ?? e.sendAt;
              const n = clicksOf(e);
              return (
                <tr key={e.id}>
                  <td>
                    <button className="link user-name-link" onClick={() => setOpen(e)}>
                      <strong>{e.toName || e.toEmail}</strong>
                    </button>
                    {e.toName && <div className="name">{e.toEmail}</div>}
                  </td>
                  <td>
                    {e.templateTitle ?? <span className="muted">Deleted template</span>}
                    <div className="name">{e.subject}</div>
                  </td>
                  <td>
                    <span className={STATUS[e.status].cls} title={e.error ?? undefined}>
                      {STATUS[e.status].label}
                    </span>
                  </td>
                  <td title={fmtDateTime(when)}>{e.status === "pending" ? fmtDateTime(when) : timeAgo(when)}</td>
                  <td className="num">{e.buttons.length ? n : <span className="muted">—</span>}</td>
                  <td className="menu-cell">
                    <RowMenu
                      label={`Actions for the email to ${e.toEmail}`}
                      items={[{ label: "View email", onSelect: () => setOpen(e) }, ...(unsent(e) ? [{ label: "Don't send", onSelect: () => cancel(e), danger: true }] : [])]}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {open && (
        <Drawer title={`To ${open.toName || open.toEmail}`} onClose={() => setOpen(null)}>
          <div className="drawer-body">
            <p>
              <span className={STATUS[open.status].cls}>{STATUS[open.status].label}</span>{" "}
              <span className="muted">
                {open.sentAt ? `Sent ${fmtDateTime(open.sentAt)}${open.fromEmail ? ` from ${open.fromEmail}` : ""}` : `Due ${fmtDateTime(open.sendAt)}`}
              </span>
            </p>
            {open.error && <p className="error">{open.error}</p>}
            <p className="portal-subject">{open.subject}</p>
            <div className="portal-email-body">{open.body}</div>
            {open.buttons.length > 0 && (
              <>
                <h3 className="perm-title">Buttons</h3>
                <table className="compact">
                  <tbody>
                    {open.buttons.map((b, i) => (
                      <tr key={i}>
                        <td>
                          <strong>{b.label}</strong>
                          <div className="name">{b.url}</div>
                        </td>
                        <td className="num">
                          {b.clicks} {b.clicks === 1 ? "click" : "clicks"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            {open.attachments.length > 0 && <p className="muted">Files: {open.attachments.join(", ")}</p>}
          </div>
        </Drawer>
      )}
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </section>
  );
}
