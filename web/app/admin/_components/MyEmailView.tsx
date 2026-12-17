"use client";

/**
 * My email: the signed-in person's own follow-up emails (the same ones as Email templates in the mobile app). They go
 * from the person's own Gmail to the people whose cards they save. Templates (up to 5) say what's sent, for which
 * event and when (right away, at a time of day, or only by hand); Sent shows what went out or is waiting; Account
 * connects the Gmail. Uses the app's own APIs (/email/…), so changes show up in both. The role's Email permissions
 * decide what can be changed here.
 */
import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { loadGoogleOAuth } from "./AdminShell";
import { Expired, api, can, seesAll, timeAgo, useAdmin } from "./client";
import { Dialog, type DialogSpec } from "./Dialog";
import { Drawer } from "./Drawer";
import { ICON, Svg, Toggle, fileToBase64 } from "./emailClient";
import { type MenuItem, RowMenu } from "./RowMenu";

type Attachment = { id: string; filename: string; mime: string; size: number };
type Template = {
  id: string;
  title: string;
  subject: string;
  body: string;
  active: boolean;
  event: string | null;
  mode: "auto" | "scheduled" | "manual";
  sendTime: string | null;
  tz: string;
  buttons: { label: string; url: string }[];
  attachments: Attachment[];
  updated: string;
};
type TemplatesData = {
  templates: Template[];
  gmail: { email: string; connectedAt: string } | null;
  gmailAvailable: boolean;
  waitingForGmail: number;
  limits: { templates: number; attachments: number; attachmentBytes: number; buttons: number };
  variables: string[];
};
type Outbox = {
  id: string;
  templateTitle: string | null;
  toEmail: string;
  toName: string | null;
  subject: string;
  sendAt: string;
  status: "waiting_gmail" | "pending" | "sending" | "sent" | "failed" | "cancelled";
  error: string | null;
  sentAt: string | null;
  created: string;
};

const TABS = [
  { id: "templates", label: "Templates", href: "/admin/my-email" },
  { id: "account", label: "Gmail account", href: "/admin/my-email/account" },
  { id: "sent", label: "Logs", href: "/admin/my-email/sent" },
] as const;
export type MyEmailTab = (typeof TABS)[number]["id"];

const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send";

const STATUS: Record<Outbox["status"], { label: string; cls: string }> = {
  waiting_gmail: { label: "WAITING FOR GMAIL", cls: "badge warn-badge" },
  pending: { label: "SCHEDULED", cls: "badge" },
  sending: { label: "SENDING", cls: "badge" },
  sent: { label: "SENT", cls: "badge on" },
  failed: { label: "FAILED", cls: "badge failed-badge" },
  cancelled: { label: "NOT SENT", cls: "badge off" },
};

/** "Right away", "Every day at 18:00", "Only by hand". */
function whenText(t: Pick<Template, "mode" | "sendTime">): string {
  return t.mode === "auto" ? "Right away" : t.mode === "scheduled" ? `At ${t.sendTime ?? "—"} (the next one after saving)` : "Only by hand";
}

const fmtTime = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default function MyEmailView({ tab }: { tab: MyEmailTab }) {
  const { me, onExpired } = useAdmin();
  const [data, setData] = useState<TemplatesData | null>(null);
  const [events, setEvents] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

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

  const load = useCallback(
    () =>
      act(async () => {
        const [t, ev] = await Promise.all([api<TemplatesData>("GET", "/email/templates"), api<{ events: string[] }>("GET", "/events")]);
        setData(t);
        setEvents(ev.events);
      }),
    [act],
  );
  useEffect(() => {
    load();
  }, [load]);

  const perm = { create: can(me, "email", "create"), edit: can(me, "email", "edit"), del: can(me, "email", "delete") };
  // With own data, each section is its own item in the sidebar's Email menu, so no tabs here. With all users the
  // sidebar has one "My email" link, so the tabs lead to the other sections.
  const inSidebar = !seesAll(me, "email");

  return (
    <section>
      <div className="head">
        <div>
          <h1>{inSidebar ? TABS.find((t) => t.id === tab)?.label : "My email"}</h1>
          <p className="muted">
            {tab === "sent"
              ? "Your latest follow-up emails: sent, waiting and failed."
              : tab === "account"
                ? "The Gmail your follow-up emails are sent from."
                : "Follow-up emails from your own Gmail to the people whose cards you save. The same templates as in the NoKard app."}
          </p>
        </div>
      </div>
      {!inSidebar && (
        <div className="tabs" role="tablist" aria-label="My email sections">
          {TABS.map((t) => (
            <Link key={t.id} href={t.href} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "tab on" : "tab"}>
              {t.label}
              {t.id === "templates" && data && <span className="tab-count">{data.templates.length}</span>}
              {t.id === "account" && data && !data.gmail && <span className="tab-dot" aria-label="Not connected" />}
            </Link>
          ))}
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="center">Loading…</p>}
      {data && tab === "templates" && <TemplatesTab data={data} events={events} perm={perm} reload={load} act={act} onExpired={onExpired} />}
      {data && tab === "sent" && <SentTab perm={perm} act={act} />}
      {data && tab === "account" && <AccountTab data={data} canEdit={perm.edit} reload={load} act={act} />}
    </section>
  );
}

type Perm = { create: boolean; edit: boolean; del: boolean };
type Act = (fn: () => Promise<void>) => Promise<void>;

function TemplatesTab({
  data,
  events,
  perm,
  reload,
  act,
  onExpired,
}: {
  data: TemplatesData;
  events: string[];
  perm: Perm;
  reload: () => Promise<void>;
  act: Act;
  onExpired: (m: string) => void;
}) {
  const [editing, setEditing] = useState<Template | "new" | null>(null);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  const full = data.templates.length >= data.limits.templates;

  const toggle = (t: Template, active: boolean) =>
    act(async () => {
      await api("PUT", `/email/templates/${t.id}`, { ...t, active });
      await reload();
    });

  const remove = (t: Template) =>
    setDialog({
      title: `Delete "${t.title}"?`,
      message: "Its emails that haven't gone yet won't be sent. Emails already sent stay in Sent.",
      confirmLabel: "Delete template",
      danger: true,
      onConfirm: async () => {
        await act(async () => {
          await api("DELETE", `/email/templates/${t.id}`);
          await reload();
        });
      },
    });

  return (
    <>
      {!data.gmail && (
        <div className="card notice">
          <strong>Gmail isn&apos;t connected.</strong> Templates are saved, but nothing is sent until you connect your Gmail on <Link href="/admin/my-email/account">Gmail account</Link>
          {data.waitingForGmail ? ` (${data.waitingForGmail} ${data.waitingForGmail === 1 ? "email is" : "emails are"} waiting)` : ""}.
        </div>
      )}
      <div className="card list">
        <div className="card-head">
          <div>
            <h2>Templates</h2>
            <p className="muted">
              {data.templates.length} of {data.limits.templates}. When you save a card with an email, the template for its event (or for all events) is
              sent the way you chose.
            </p>
          </div>
          {perm.create && (
            <button className="primary btn-icon" disabled={full} title={full ? "Delete one to add another" : undefined} onClick={() => setEditing("new")}>
              <Svg d={ICON.plus} /> New template
            </button>
          )}
        </div>
        {data.templates.length === 0 ? (
          <p className="muted pad">No templates yet.</p>
        ) : (
          <table className="compact">
            <thead>
              <tr>
                <th>Template</th>
                <th>For event</th>
                <th>When it sends</th>
                <th>On</th>
                <th>Changed</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.templates.map((t) => (
                <tr key={t.id}>
                  <td>
                    <strong>{t.title}</strong>
                    <div className="muted my-sub">{t.subject}</div>
                  </td>
                  <td>{t.event ?? <span className="muted">All events</span>}</td>
                  <td>{whenText(t)}</td>
                  <td>
                    <Toggle on={t.active} label={`${t.title} on`} disabled={!perm.edit} onChange={(on) => toggle(t, on)} />
                  </td>
                  <td className="muted">{timeAgo(t.updated)}</td>
                  <td className="menu-cell">
                    <RowMenu
                      label={`Actions for ${t.title}`}
                      items={[
                        { label: perm.edit ? "Edit" : "View", onSelect: () => setEditing(t) },
                        ...(perm.del ? [{ label: "Delete", onSelect: () => remove(t), danger: true }] : []),
                      ] satisfies MenuItem[]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {editing && (
        <Drawer title={editing === "new" ? "New template" : perm.edit ? `Edit ${editing.title}` : editing.title} onClose={() => setEditing(null)}>
          <TemplateForm
            key={editing === "new" ? "new" : editing.id}
            template={editing === "new" ? null : editing}
            data={data}
            events={events}
            readOnly={editing !== "new" && !perm.edit}
            onClose={() => setEditing(null)}
            onSaved={async (t) => {
              await reload();
              // A new template stays open, so files can be added to it.
              if (t) setEditing(t);
              else setEditing(null);
            }}
            onExpired={onExpired}
          />
        </Drawer>
      )}
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

function TemplateForm({
  template,
  data,
  events,
  readOnly,
  onClose,
  onSaved,
  onExpired,
}: {
  template: Template | null;
  data: TemplatesData;
  events: string[];
  readOnly: boolean;
  onClose: () => void;
  onSaved: (t: Template | null) => Promise<void>;
  onExpired: (m: string) => void;
}) {
  const [title, setTitle] = useState(template?.title ?? "");
  const [subject, setSubject] = useState(template?.subject ?? "");
  const [body, setBody] = useState(template?.body ?? "Hi {{first_name}},\n\nGreat meeting you at {{event}}.\n\n{{my_name}}");
  const [event, setEvent] = useState(template?.event ?? "");
  const [mode, setMode] = useState<Template["mode"]>(template?.mode ?? "auto");
  const [sendTime, setSendTime] = useState(template?.sendTime ?? "18:00");
  const [active, setActive] = useState(template?.active ?? true);
  const [buttons, setButtons] = useState(template?.buttons ?? []);
  const [attachments, setAttachments] = useState<Attachment[]>(template?.attachments ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (e: unknown) => {
    if (e instanceof Expired) onExpired(e.message);
    else setError((e as Error).message);
  };

  const insertVar = (v: string) => setBody((b) => `${b}{{${v}}}`);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const tz = template?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "Asia/Kolkata";
      const payload = { title, subject, body, active, event: event || null, mode, sendTime: mode === "scheduled" ? sendTime : null, tz, buttons };
      if (template) {
        await api("PUT", `/email/templates/${template.id}`, payload);
        await onSaved(null);
      } else {
        const r = await api<{ template: Template }>("POST", "/email/templates", payload);
        await onSaved(r.template);
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function addFile(file: File) {
    if (!template) return;
    setError(null);
    if (file.size > data.limits.attachmentBytes) return setError(`Each file can be up to ${data.limits.attachmentBytes / 1024 / 1024} MB.`);
    try {
      const r = await api<{ attachment: Attachment }>("POST", `/email/templates/${template.id}/attachments`, {
        filename: file.name,
        mime: file.type || "application/octet-stream",
        data: await fileToBase64(file),
      });
      setAttachments((a) => [...a, r.attachment]);
    } catch (err) {
      fail(err);
    }
  }

  async function removeFile(a: Attachment) {
    if (!template) return;
    try {
      await api("DELETE", `/email/templates/${template.id}/attachments/${a.id}`);
      setAttachments((list) => list.filter((x) => x.id !== a.id));
    } catch (err) {
      fail(err);
    }
  }

  return (
    <form className="my-template-form" onSubmit={submit} noValidate>
      <div className="drawer-body">
        <label>
          Title
          <input maxLength={80} disabled={readOnly} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Thanks for meeting" autoFocus={!template} />
          <span className="hint">Only you see this.</span>
        </label>
        <label>
          Subject
          <input maxLength={200} disabled={readOnly} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Great meeting you, {{first_name}}" />
        </label>
        <label>
          Email
          <textarea rows={8} maxLength={20000} disabled={readOnly} value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
        {!readOnly && (
          <div className="my-vars" aria-label="Insert a detail">
            <span className="muted">Insert:</span>
            {data.variables.map((v) => (
              <button key={v} type="button" className="chip" onClick={() => insertVar(v)}>
                {`{{${v}}}`}
              </button>
            ))}
          </div>
        )}

        <h3 className="my-section">When it sends</h3>
        <label>
          For cards saved under
          <select disabled={readOnly} value={event} onChange={(e) => setEvent(e.target.value)}>
            <option value="">All events</option>
            {[...new Set([...(template?.event ? [template.event] : []), ...events])].map((ev) => (
              <option key={ev} value={ev}>
                {ev}
              </option>
            ))}
          </select>
          <span className="hint">A template for the card&apos;s event is used before one for all events.</span>
        </label>
        <label>
          Send
          <select disabled={readOnly} value={mode} onChange={(e) => setMode(e.target.value as Template["mode"])}>
            <option value="auto">Right away, when the card is saved</option>
            <option value="scheduled">At a time of day</option>
            <option value="manual">Only by hand (Email on the card in the app)</option>
          </select>
        </label>
        {mode === "scheduled" && (
          <label>
            Time
            <input type="time" disabled={readOnly} value={sendTime} onChange={(e) => setSendTime(e.target.value)} />
            <span className="hint">The next {sendTime || "—"} after the card is saved, in your time zone.</span>
          </label>
        )}
        <label className="check">
          <input type="checkbox" disabled={readOnly} checked={active} onChange={(e) => setActive(e.target.checked)} /> On
        </label>

        <h3 className="my-section">Buttons</h3>
        {buttons.map((b, i) => (
          <div key={i} className="my-button-row">
            <input
              aria-label={`Button ${i + 1} text`}
              placeholder="Text, e.g. Book a call"
              maxLength={40}
              disabled={readOnly}
              value={b.label}
              onChange={(e) => setButtons((bs) => bs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
            />
            <input
              aria-label={`Button ${i + 1} link`}
              placeholder="https://…, mailto: or tel:"
              disabled={readOnly}
              value={b.url}
              onChange={(e) => setButtons((bs) => bs.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))}
            />
            {!readOnly && (
              <button type="button" className="icon-btn ghost danger" aria-label={`Remove button ${i + 1}`} onClick={() => setButtons((bs) => bs.filter((_, j) => j !== i))}>
                <Svg d={ICON.trash} />
              </button>
            )}
          </div>
        ))}
        {!readOnly && buttons.length < data.limits.buttons && (
          <button type="button" className="link" onClick={() => setButtons((bs) => [...bs, { label: "", url: "" }])}>
            + Add a button
          </button>
        )}
        {buttons.length === 0 && readOnly && <p className="muted">None.</p>}

        <h3 className="my-section">Files</h3>
        {!template ? (
          <p className="muted">Save the template first, then add files.</p>
        ) : (
          <>
            {attachments.length === 0 && <p className="muted">None.</p>}
            <ul className="my-files">
              {attachments.map((a) => (
                <li key={a.id}>
                  <span>
                    {a.filename} <span className="muted">({Math.max(1, Math.round(a.size / 1024))} KB)</span>
                  </span>
                  {!readOnly && (
                    <button type="button" className="link danger" onClick={() => removeFile(a)}>
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {!readOnly && attachments.length < data.limits.attachments && (
              <label className="file-btn">
                Add a file
                <input
                  type="file"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) addFile(f);
                  }}
                />
              </label>
            )}
          </>
        )}
        {error && <p className="error">{error}</p>}
      </div>
      <div className="drawer-foot">
        {readOnly ? (
          <button type="button" onClick={onClose}>
            Close
          </button>
        ) : (
          <>
            <button type="button" onClick={onClose} disabled={busy}>
              {template ? "Close" : "Cancel"}
            </button>
            <button className="primary" type="submit" disabled={busy}>
              {busy ? "Saving…" : template ? "Save" : "Create template"}
            </button>
          </>
        )}
      </div>
    </form>
  );
}

function SentTab({ perm, act }: { perm: Perm; act: Act }) {
  const [emails, setEmails] = useState<Outbox[] | null>(null);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);

  const load = useCallback(() => act(async () => setEmails((await api<{ emails: Outbox[] }>("GET", "/email/outbox")).emails)), [act]);
  useEffect(() => {
    load();
  }, [load]);

  const cancel = (o: Outbox) =>
    setDialog({
      title: "Don't send this email?",
      message: `To ${o.toName ? `${o.toName} (${o.toEmail})` : o.toEmail}: "${o.subject}".`,
      confirmLabel: "Don't send",
      danger: true,
      onConfirm: async () => {
        await act(async () => {
          await api("DELETE", `/email/outbox/${o.id}`);
          await load();
        });
      },
    });

  if (!emails) return <p className="center">Loading…</p>;
  return (
    <div className="card list">
      <div className="card-head">
        <div>
          <h2>Email logs</h2>
          <p className="muted">Your latest 100 follow-up emails: sent, waiting and failed.</p>
        </div>
        <button onClick={load}>Refresh</button>
      </div>
      {emails.length === 0 ? (
        <p className="muted pad">Nothing yet. Emails show up here when you save cards with a template on.</p>
      ) : (
        <table className="compact">
          <thead>
            <tr>
              <th>To</th>
              <th>Subject</th>
              <th>Template</th>
              <th>Status</th>
              <th>When</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {emails.map((o) => {
              const s = STATUS[o.status];
              const canCancel = perm.del && ["waiting_gmail", "pending", "failed"].includes(o.status);
              return (
                <tr key={o.id}>
                  <td>
                    {o.toName ?? o.toEmail}
                    {o.toName && <div className="muted my-sub">{o.toEmail}</div>}
                  </td>
                  <td>{o.subject}</td>
                  <td className="muted">{o.templateTitle ?? "—"}</td>
                  <td>
                    <span className={s.cls}>{s.label}</span>
                    {o.error && <div className="error my-sub">{o.error}</div>}
                  </td>
                  <td className="muted">{fmtTime(o.sentAt ?? o.sendAt)}</td>
                  <td className="menu-cell">
                    <RowMenu label={`Actions for the email to ${o.toEmail}`} items={canCancel ? [{ label: "Don't send", onSelect: () => cancel(o), danger: true }] : []} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}

function AccountTab({ data, canEdit, reload, act }: { data: TemplatesData; canEdit: boolean; reload: () => Promise<void>; act: Act }) {
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);

  const connect = () =>
    act(async () => {
      const { clientId } = await api<{ clientId: string | null }>("GET", "/auth/google");
      if (!clientId) throw new Error("Google isn't set up on the server yet. Ask an admin (Settings → API keys → Google).");
      const oauth = await loadGoogleOAuth();
      setBusy(true);
      const code = await new Promise<string>((resolve, reject) => {
        oauth
          .initCodeClient({
            client_id: clientId,
            scope: `openid email ${GMAIL_SCOPE}`,
            ux_mode: "popup",
            select_account: true,
            callback: (r) => (r.code ? resolve(r.code) : reject(new Error(r.error === "access_denied" ? "Gmail wasn't connected." : "Google sign-in failed. Try again."))),
            error_callback: (e) => reject(new Error(e.type === "popup_closed" ? "The Google window was closed." : "Google sign-in failed. Try again.")),
          })
          .requestCode();
      }).finally(() => setBusy(false));
      setBusy(true);
      try {
        await api("POST", "/email/gmail", { code, web: true });
        await reload();
      } finally {
        setBusy(false);
      }
    });

  const disconnect = () =>
    setDialog({
      title: "Disconnect Gmail?",
      message: "Nothing is sent from it any more. Emails that haven't gone yet wait until you connect Gmail again.",
      confirmLabel: "Disconnect",
      danger: true,
      onConfirm: async () => {
        await act(async () => {
          await api("DELETE", "/email/gmail");
          await reload();
        });
      },
    });

  return (
    <div className="card free-row">
      <div>
        <h2>Gmail</h2>
        {data.gmail ? (
          <p className="muted">
            Sending from <strong>{data.gmail.email}</strong>, connected {timeAgo(data.gmail.connectedAt)}. NoKard can only send email from it; it can&apos;t
            read your mail.
          </p>
        ) : data.gmailAvailable ? (
          <p className="muted">
            Not connected. Connect your Gmail so your templates can be sent from it. NoKard only asks to send email, not to read it.
            {data.waitingForGmail ? ` ${data.waitingForGmail} ${data.waitingForGmail === 1 ? "email is" : "emails are"} waiting.` : ""}
          </p>
        ) : (
          <p className="muted">Gmail sending isn&apos;t set up on the server yet. Ask an admin (Settings → API keys → Google).</p>
        )}
      </div>
      {canEdit &&
        (data.gmail ? (
          <button className="danger" onClick={disconnect}>
            Disconnect
          </button>
        ) : (
          data.gmailAvailable && (
            <button className="primary" onClick={connect} disabled={busy}>
              {busy ? "Connecting…" : "Connect Gmail"}
            </button>
          )
        ))}
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}
