"use client";

/**
 * Send a notification to the users picked on the Users page: choose a saved template (or write a one-off message),
 * see how it reads, send. Each user gets their own details in the {{variables}}; tapping it opens the app.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { Expired, api } from "./client";
import {
  type PushTemplate,
  type PushVariable,
  preview,
} from "./NotificationsView";
import { SearchSelect } from "./SearchSelect";

type Result = {
  sent: number;
  reached: number;
  skipped: { username: string; reason: string }[];
};
const CUSTOM = "custom";
/** Spaced blocks, like the other side panels. */
const BODY = { display: "grid", gap: 16, alignContent: "start" } as const;

export function NotifyDrawer({
  usernames,
  onClose,
  onExpired,
}: {
  usernames: string[];
  onClose: () => void;
  onExpired: (m: string) => void;
}) {
  const [data, setData] = useState<{
    templates: PushTemplate[];
    variables: PushVariable[];
    enabled: boolean;
  } | null>(null);
  const [choice, setChoice] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const fail = (e: unknown) => {
    if (e instanceof Expired) onExpired(e.message);
    else setError((e as Error).message);
  };
  useEffect(() => {
    api<NonNullable<typeof data>>("GET", "/admin/api/push-templates").then(
      (d) => {
        setData(d);
        setChoice(d.templates[0]?.id ?? CUSTOM);
      },
      fail,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const template = data?.templates.find((t) => t.id === choice);
  const shownTitle = template ? template.title : title;
  const shownBody = template ? template.body : body;

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(
        await api<Result>(
          "POST",
          "/admin/api/push-send",
          template
            ? { usernames, templateId: template.id }
            : { usernames, title, body },
        ),
      );
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };

  const canSend = !!data?.enabled && !!shownTitle.trim() && !!shownBody.trim();

  if (result)
    return (
      <form onSubmit={(e) => (e.preventDefault(), onClose())}>
        <div className="drawer-body" style={BODY}>
          <p style={{ margin: 0 }}>
            <strong>
              Sent to {result.reached} of {usernames.length}{" "}
              {usernames.length === 1 ? "user" : "users"}
            </strong>
            {result.sent > result.reached && ` (${result.sent} phones)`}.
          </p>
          {result.skipped.length > 0 && (
            <>
              <p className="muted">Not reached ({result.skipped.length}):</p>
              <ul
                className="muted small"
                style={{ maxHeight: 200, overflow: "auto" }}
              >
                {result.skipped.map((s) => (
                  <li key={s.username}>
                    {s.username}: {s.reason}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <footer className="drawer-foot">
          <button className="primary" type="submit">
            Done
          </button>
        </footer>
      </form>
    );

  return (
    <form onSubmit={(e) => (e.preventDefault(), canSend && send())}>
      <div className="drawer-body" style={BODY}>
        <p className="muted" style={{ margin: 0 }}>
          To <strong>{usernames.length}</strong>{" "}
          {usernames.length === 1 ? "user" : "users"}
          {usernames.length <= 3 ? `: ${usernames.join(", ")}` : ""}. Each gets
          their own details in the message, and tapping it opens the app.
        </p>
        {error && <p className="error">{error}</p>}
        {!data && !error && <p className="muted">Loading…</p>}
        {data && !data.enabled && (
          <p className="card notice">
            Notifications aren&apos;t set up on this server
            (FCM_SERVICE_ACCOUNT).
          </p>
        )}
        {data && (
          <>
            <label style={{ margin: 0 }}>
              <span className="field-label">Template</span>
              <SearchSelect
                block
                label="Template"
                placeholder="Search templates…"
                value={choice}
                options={[
                  ...data.templates.map((t) => ({
                    value: t.id,
                    label: t.name,
                  })),
                  { value: CUSTOM, label: "Write a one-off message…" },
                ]}
                onChange={setChoice}
              />
            </label>
            {!template && (
              <>
                <label>
                  Title
                  <input
                    value={title}
                    maxLength={65}
                    placeholder="Hi {{first_name}}"
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
                <label>
                  Text
                  <textarea
                    rows={4}
                    value={body}
                    maxLength={240}
                    onChange={(e) => setBody(e.target.value)}
                  />
                </label>
                <span className="muted small">
                  Variables:{" "}
                  {data.variables.map((v) => `{{${v.token}}}`).join(" ")}. To
                  reuse a message, save it as a template on the{" "}
                  <Link href="/admin/notifications">Notifications</Link> page.
                </span>
              </>
            )}
            <div className="card" style={{ margin: 0, padding: 16 }}>
              <span className="muted small">Preview (sample details)</span>
              <div>
                <strong>
                  {preview(shownTitle, data.variables) || "Title"}
                </strong>
              </div>
              <div className="name">
                {preview(shownBody, data.variables) || "Text"}
              </div>
            </div>
          </>
        )}
      </div>
      <footer className="drawer-foot">
        <button type="button" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button className="primary" type="submit" disabled={busy || !canSend}>
          {busy
            ? "Sending…"
            : `Send to ${usernames.length} ${usernames.length === 1 ? "user" : "users"}`}
        </button>
      </footer>
    </form>
  );
}
