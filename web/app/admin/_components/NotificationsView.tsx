"use client";

/**
 * Notifications: the templates (title and text with {{variables}}) the admin sends to users, for offers and news.
 * They're sent from the Users page: pick users, pick a template, and each user gets their own details filled in.
 */
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Expired, api, can, timeAgo, useAdmin } from "./client";
import { Dialog, type DialogSpec } from "./Dialog";
import { Drawer } from "./Drawer";

export type PushTemplate = {
  id: string;
  name: string;
  title: string;
  body: string;
  createdBy: string | null;
  updated: string;
};
export type PushVariable = { token: string; label: string; sample: string };
type Data = {
  templates: PushTemplate[];
  variables: PushVariable[];
  enabled: boolean;
};

/** The text as a user would see it, with the sample values filled in. */
export const preview = (text: string, vars: PushVariable[]) =>
  text.replace(
    /\{\{\s*([a-z_]+)\s*\}\}/g,
    (_, t: string) => vars.find((v) => v.token === t)?.sample ?? "",
  );

export default function NotificationsView() {
  const { me, onExpired } = useAdmin();
  const canEdit = can(me, "users", "edit");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<PushTemplate | "new" | null>(null);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof Expired) onExpired(e.message);
      else setError((e as Error).message);
    },
    [onExpired],
  );
  const load = useCallback(
    () => api<Data>("GET", "/admin/api/push-templates").then(setData, fail),
    [fail],
  );
  useEffect(() => {
    load();
  }, [load]);

  const remove = (t: PushTemplate) =>
    setDialog({
      title: `Delete "${t.name}"?`,
      message: "Notifications already sent aren't affected.",
      confirmLabel: "Delete",
      danger: true,
      onConfirm: async () => {
        try {
          await api("DELETE", `/admin/api/push-templates/${t.id}`);
          await load();
        } catch (e) {
          if (e instanceof Expired) onExpired(e.message);
          else return (e as Error).message;
        }
      },
    });

  return (
    <section>
      <div className="head">
        <div>
          <h1>Notifications</h1>
          <p className="muted">
            Templates for messages to users&apos; phones: offers, news,
            reminders. Send them from the Users page: choose users (or filter by
            usage), pick a template, and each user gets their own details.
            Tapping a notification opens the app.
          </p>
        </div>
        {canEdit && (
          <button className="primary" onClick={() => setEditing("new")}>
            New template
          </button>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {data && !data.enabled && (
        <p className="card notice">
          Notifications aren&apos;t set up on this server yet
          (FCM_SERVICE_ACCOUNT), so nothing can be sent.
        </p>
      )}
      {!data && !error && <p className="center">Loading…</p>}
      {data && (
        <div className="card list">
          <table className="users">
            <thead>
              <tr>
                <th>Template</th>
                <th>Notification</th>
                <th>Updated</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.templates.length === 0 && (
                <tr>
                  <td colSpan={4} className="empty-row">
                    No templates yet. Create one, for example an offer: &quot;Hi{" "}
                    {"{{first_name}}"}, 20% off all plans this week.&quot;
                  </td>
                </tr>
              )}
              {data.templates.map((t) => (
                <tr key={t.id}>
                  <td>
                    <strong>{t.name}</strong>
                  </td>
                  <td>
                    <div>
                      <strong>{preview(t.title, data.variables)}</strong>
                    </div>
                    <div className="name">
                      {preview(t.body, data.variables)}
                    </div>
                  </td>
                  <td>{timeAgo(t.updated)}</td>
                  <td>
                    {canEdit && (
                      <div className="row">
                        <button onClick={() => setEditing(t)}>Edit</button>
                        <button
                          className="link danger"
                          onClick={() => remove(t)}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && data && (
        <Drawer
          title={editing === "new" ? "New template" : "Edit template"}
          onClose={() => setEditing(null)}
        >
          <TemplateForm
            template={editing === "new" ? null : editing}
            variables={data.variables}
            onCancel={() => setEditing(null)}
            onSaved={async () => {
              setEditing(null);
              await load();
            }}
            onExpired={onExpired}
          />
        </Drawer>
      )}
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </section>
  );
}

function TemplateForm({
  template,
  variables,
  onCancel,
  onSaved,
  onExpired,
}: {
  template: PushTemplate | null;
  variables: PushVariable[];
  onCancel: () => void;
  onSaved: () => Promise<void>;
  onExpired: (m: string) => void;
}) {
  const [name, setName] = useState(template?.name ?? "");
  const [title, setTitle] = useState(template?.title ?? "");
  const [body, setBody] = useState(template?.body ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = useRef<"title" | "body">("body");

  const insert = (token: string) => {
    const t = `{{${token}}}`;
    if (last.current === "title")
      setTitle((v) => `${v}${v && !v.endsWith(" ") ? " " : ""}${t}`);
    else setBody((v) => `${v}${v && !v.endsWith(" ") ? " " : ""}${t}`);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (template)
        await api("PUT", `/admin/api/push-templates/${template.id}`, {
          name,
          title,
          body,
        });
      else
        await api("POST", "/admin/api/push-templates", { name, title, body });
      await onSaved();
    } catch (err) {
      if (err instanceof Expired) onExpired(err.message);
      else setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <div className="drawer-body">
        <label>
          Template name (only you see it)
          <input
            value={name}
            maxLength={80}
            placeholder="December offer"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Title
          <input
            value={title}
            maxLength={65}
            placeholder="Hi {{first_name}}, a gift for you"
            onFocus={() => (last.current = "title")}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          Text
          <textarea
            rows={4}
            value={body}
            maxLength={240}
            placeholder="20% off every plan until Sunday. Tap to open the app."
            onFocus={() => (last.current = "body")}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        <div>
          <span className="muted small">
            Add the user&apos;s own details (click to insert into the field you
            were typing in):
          </span>
          <div className="chips" style={{ marginTop: 6 }}>
            {variables.map((v) => (
              <button
                type="button"
                key={v.token}
                className="chip"
                title={`e.g. ${v.sample}`}
                onClick={() => insert(v.token)}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
        <div className="card" style={{ margin: "12px 0 0" }}>
          <span className="muted small">Preview (with sample details)</span>
          <div>
            <strong>{preview(title, variables) || "Title"}</strong>
          </div>
          <div className="name">{preview(body, variables) || "Text"}</div>
        </div>
        {error && <p className="error">{error}</p>}
      </div>
      <footer className="drawer-foot">
        <button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? "Saving…" : "Save template"}
        </button>
      </footer>
    </form>
  );
}
