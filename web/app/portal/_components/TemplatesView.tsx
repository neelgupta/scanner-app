"use client";

/**
 * Templates: the same templates as Email templates in the app (they're kept on the server, so a change here shows on
 * the phone the next time it opens that screen, and the other way round). Add, edit, switch on or off, delete; files
 * can be attached once a template is saved.
 */
import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Dialog, type DialogSpec } from "../../admin/_components/Dialog";
import { Drawer } from "../../admin/_components/Drawer";
import { ICON, Svg, Toggle, fileToBase64, kb } from "../../admin/_components/emailClient";
import { RowMenu } from "../../admin/_components/RowMenu";
import { type ClickReport, type EmailSetup, type Template, type TemplateButton, api, localTz, useAct } from "./client";

const MODE_LABEL: Record<Template["mode"], string> = {
  auto: "Sent when you save a card",
  scheduled: "Sent at a time of day",
  manual: "Sent only when you choose",
};

/** What the API takes for a template (new or changed). */
const bodyOf = (t: Pick<Template, "title" | "subject" | "body" | "active" | "event" | "mode" | "sendTime" | "buttons">) => ({
  title: t.title,
  subject: t.subject,
  body: t.body,
  active: t.active,
  event: t.event,
  mode: t.mode,
  sendTime: t.mode === "scheduled" ? t.sendTime : null,
  tz: localTz(),
  buttons: t.buttons,
});

export default function TemplatesView() {
  const [setup, setSetup] = useState<EmailSetup | null>(null);
  const [clicks, setClicks] = useState<Record<string, ClickReport>>({});
  const [events, setEvents] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Template | "new" | null>(null);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  const act = useAct(setError);

  const load = useCallback(async () => {
    await act(async () => {
      const [s, e] = await Promise.all([api<EmailSetup>("GET", "/email/templates"), api<{ events: string[] }>("GET", "/events")]);
      setSetup(s);
      setEvents(e.events);
      // The click counts are extra: the templates show without them.
      const r = await api<{ templates: ClickReport[] }>("GET", `/email/report?tz=${encodeURIComponent(localTz())}`).catch(() => ({ templates: [] }));
      setClicks(Object.fromEntries(r.templates.map((c) => [c.templateId, c])));
    });
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const toggle = (t: Template, active: boolean) =>
    act(async () => {
      await api("PUT", `/email/templates/${t.id}`, bodyOf({ ...t, active }));
      await load();
    });

  const remove = (t: Template) =>
    setDialog({
      title: `Delete "${t.title}"?`,
      message: "Its emails that haven't gone yet are cancelled. Emails already sent, and their clicks, stay in your reports. It's deleted from the app too.",
      confirmLabel: "Delete template",
      danger: true,
      onConfirm: async () => {
        await act(async () => {
          await api("DELETE", `/email/templates/${t.id}`);
          await load();
        });
      },
    });

  const full = !!setup && setup.templates.length >= setup.limits.templates;

  return (
    <section>
      <div className="head">
        <div>
          <h1>Email templates</h1>
          <p className="muted">
            Emails sent to the people whose cards you save. The same templates as in the app: change them here or on your phone.
          </p>
        </div>
        <button className="primary btn-icon" disabled={!setup || full} title={full ? `Up to ${setup?.limits.templates} templates` : undefined} onClick={() => setEditing("new")}>
          <Svg d={ICON.plus} /> New template
        </button>
      </div>
      {error && <p className="error">{error}</p>}

      {setup && !setup.account && (
        <div className="card notice">
          <strong>No email account connected.</strong> Emails wait until you connect Gmail or another email account.{" "}
          {setup.waitingForGmail > 0 && `${setup.waitingForGmail} ${setup.waitingForGmail === 1 ? "is" : "are"} waiting now. `}
          <Link href="/portal/account">Connect an account</Link>
        </div>
      )}

      {editing && setup && (
        <Drawer title={editing === "new" ? "New template" : `Edit ${editing.title}`} onClose={() => setEditing(null)}>
          <TemplateForm
            key={editing === "new" ? "new" : editing.id}
            template={editing === "new" ? null : editing}
            setup={setup}
            events={events}
            onCancel={() => setEditing(null)}
            onSaved={async (saved, keepOpen) => {
              await load();
              setEditing(keepOpen ? saved : null);
            }}
          />
        </Drawer>
      )}

      {setup && setup.templates.length === 0 && (
        <div className="card empty-plans">
          <p className="muted">No templates yet. Make one with New template to email people automatically when you save their card.</p>
        </div>
      )}

      <div className="portal-templates">
        {setup?.templates.map((t) => {
          const c = clicks[t.id];
          const totalClicks = c?.buttons.reduce((n, b) => n + b.clicks, 0) ?? 0;
          return (
            <article key={t.id} className={t.active ? "card portal-template" : "card portal-template off"}>
              <div className="plan-top">
                <h2>{t.title}</h2>
                <div className="row">
                  <Toggle on={t.active} label={t.active ? "On: switch off" : "Off: switch on"} onChange={(on) => toggle(t, on)} />
                  <RowMenu
                    label={`Actions for ${t.title}`}
                    items={[
                      { label: "Edit", onSelect: () => setEditing(t) },
                      { label: "Delete template", onSelect: () => remove(t), danger: true },
                    ]}
                  />
                </div>
              </div>
              <p className="portal-subject">{t.subject}</p>
              <p className="muted portal-snippet">{t.body.length > 180 ? `${t.body.slice(0, 180)}…` : t.body}</p>
              <div className="perm-chips">
                <span className="badge">
                  {MODE_LABEL[t.mode]}
                  {t.mode === "scheduled" && t.sendTime ? ` · ${t.sendTime}` : ""}
                </span>
                <span className="badge">{t.event ?? "All events"}</span>
                {t.buttons.length > 0 && (
                  <span className="badge">
                    {t.buttons.length} {t.buttons.length === 1 ? "button" : "buttons"}
                  </span>
                )}
                {t.attachments.length > 0 && (
                  <span className="badge">
                    {t.attachments.length} {t.attachments.length === 1 ? "file" : "files"}
                  </span>
                )}
              </div>
              <p className="muted small-line plan-foot">
                {c ? `${c.sent} sent · ${totalClicks} ${totalClicks === 1 ? "click" : "clicks"} by ${c.clickedBy} ${c.clickedBy === 1 ? "person" : "people"}` : "Not sent yet"}
              </p>
            </article>
          );
        })}
      </div>
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </section>
  );
}

function TemplateForm({
  template,
  setup,
  events,
  onCancel,
  onSaved,
}: {
  template: Template | null;
  setup: EmailSetup;
  events: string[];
  onCancel: () => void;
  /** keepOpen: a new template was just made; the form stays open on it so files can be added. */
  onSaved: (t: Template, keepOpen: boolean) => void;
}) {
  const [title, setTitle] = useState(template?.title ?? "");
  const [subject, setSubject] = useState(template?.subject ?? "");
  const [body, setBody] = useState(template?.body ?? "");
  const [mode, setMode] = useState<Template["mode"]>(template?.mode ?? "auto");
  const [sendTime, setSendTime] = useState(template?.sendTime ?? "18:00");
  const [event, setEvent] = useState(template?.event ?? "");
  const [active, setActive] = useState(template?.active ?? true);
  const [buttons, setButtons] = useState<TemplateButton[]>(template?.buttons ?? []);
  const [files, setFiles] = useState(template?.attachments ?? []);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const act = useAct(setError);

  /** Puts {{variable}} where the cursor is in the text. */
  const insert = (v: string) => {
    const el = bodyRef.current;
    const tag = `{{${v}}}`;
    if (!el) return setBody((b) => b + tag);
    const [a, z] = [el.selectionStart, el.selectionEnd];
    setBody((b) => b.slice(0, a) + tag + b.slice(z));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + tag.length, a + tag.length);
    });
  };

  const setButton = (i: number, change: Partial<TemplateButton>) => setButtons((bs) => bs.map((b, j) => (j === i ? { ...b, ...change } : b)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    await act(async () => {
      const data = bodyOf({ title, subject, body, active, event: event || null, mode, sendTime, buttons });
      if (template) {
        const r = await api<{ template: Template }>("PUT", `/email/templates/${template.id}`, data);
        onSaved(r.template, false);
      } else {
        const r = await api<{ template: Template }>("POST", "/email/templates", data);
        onSaved(r.template, true);
      }
    });
    setBusy(false);
  }

  const upload = (file: File) =>
    act(async () => {
      if (!template) return;
      if (file.size > setup.limits.attachmentBytes) throw new Error(`Each file can be up to ${kb(setup.limits.attachmentBytes)}.`);
      setBusy(true);
      try {
        const r = await api<{ attachment: Template["attachments"][number] }>("POST", `/email/templates/${template.id}/attachments`, {
          filename: file.name,
          mime: file.type || "application/octet-stream",
          data: await fileToBase64(file),
        });
        setFiles((f) => [...f, r.attachment]);
      } finally {
        setBusy(false);
      }
    });

  const removeFile = (id: string) =>
    act(async () => {
      if (!template) return;
      await api("DELETE", `/email/templates/${template.id}/attachments/${id}`);
      setFiles((f) => f.filter((x) => x.id !== id));
    });

  const eventOptions = event && !events.includes(event) ? [event, ...events] : events;

  return (
    <form onSubmit={submit} noValidate>
      <div className="drawer-body">
        {!template && <p className="muted">Files can be attached once the template is saved.</p>}
        <label>
          Title (only you see it)
          <input required maxLength={80} autoFocus placeholder="e.g. Thanks for meeting" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          Subject
          <input required maxLength={200} placeholder="Great meeting you, {{first_name}}" value={subject} onChange={(e) => setSubject(e.target.value)} />
        </label>
        <label>
          Email
          <textarea
            ref={bodyRef}
            rows={9}
            maxLength={20000}
            placeholder={"Hi {{first_name}},\n\nIt was great meeting you at {{event}}.\n\n{{my_name}}"}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        <div className="perm-chips portal-vars" aria-label="Insert a detail">
          {setup.variables.map((v) => (
            <button key={v} type="button" className="chip" onClick={() => insert(v)}>
              {`{{${v}}}`}
            </button>
          ))}
        </div>

        <h3 className="perm-title">Buttons</h3>
        <p className="hint">Each click is counted (see Clicks), then the person goes on to the link.</p>
        {buttons.map((b, i) => (
          <div key={i} className="portal-button-row">
            <input aria-label={`Button ${i + 1} text`} maxLength={40} placeholder="Button text, e.g. Book a call" value={b.label} onChange={(e) => setButton(i, { label: e.target.value })} />
            <input aria-label={`Button ${i + 1} link`} maxLength={2000} placeholder="https://… , mailto: or tel:" value={b.url} onChange={(e) => setButton(i, { url: e.target.value })} />
            <button type="button" className="icon-btn ghost" aria-label={`Remove button ${i + 1}`} onClick={() => setButtons((bs) => bs.filter((_, j) => j !== i))}>
              <Svg d={ICON.close} />
            </button>
          </div>
        ))}
        {buttons.length < setup.limits.buttons && (
          <button type="button" className="link" onClick={() => setButtons((bs) => [...bs, { label: "", url: "" }])}>
            + Add button
          </button>
        )}

        <h3 className="perm-title">When to send</h3>
        {(["auto", "scheduled", "manual"] as const).map((m) => (
          <label key={m} className="check">
            <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} /> {MODE_LABEL[m]}
          </label>
        ))}
        {mode === "scheduled" && (
          <label>
            Time ({localTz()})
            <input type="time" required value={sendTime} onChange={(e) => setSendTime(e.target.value)} />
            <span className="hint">Cards saved before this time get it today; after it, tomorrow.</span>
          </label>
        )}
        <label>
          For cards saved under
          <select value={event} onChange={(e) => setEvent(e.target.value)}>
            <option value="">All events</option>
            {eventOptions.map((ev) => (
              <option key={ev} value={ev}>
                {ev}
              </option>
            ))}
          </select>
          <span className="hint">A template for the card's event is used before one for all events.</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> On (send this template)
        </label>

        {template && (
          <>
            <h3 className="perm-title">Files</h3>
            <p className="hint">Sent with every email of this template. Up to {setup.limits.attachments} files.</p>
            {files.map((f) => (
              <div key={f.id} className="portal-file">
                <span>
                  {f.filename} <span className="muted">· {kb(f.size)}</span>
                </span>
                <button type="button" className="link danger" onClick={() => removeFile(f.id)}>
                  Remove
                </button>
              </div>
            ))}
            {files.length < setup.limits.attachments && (
              <label className="portal-upload">
                <input
                  type="file"
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) upload(f);
                  }}
                />
              </label>
            )}
          </>
        )}
        {error && <p className="error">{error}</p>}
      </div>
      <footer className="drawer-foot">
        <button type="button" onClick={onCancel}>
          {template ? "Close" : "Cancel"}
        </button>
        <button className="primary" type="submit" disabled={busy}>
          {template ? "Save template" : "Create template"}
        </button>
      </footer>
    </form>
  );
}
