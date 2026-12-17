"use client";

/**
 * Email → Templates: Published (live) and Custom (drafts), filtered by category. Automatic categories (⚡) are sent by
 * NoKard itself, using the newest published template; any template can also be sent by hand to chosen users.
 */
import { MultiSearchSelect, SearchSelect } from "./SearchSelect";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CATEGORIES, categoryLabel, isAuto } from "@/lib/mailShared";
import { type User, api, fmtDate } from "./client";
import { Dialog, type DialogSpec } from "./Dialog";
import { EmailFrame, EmailHeader, ICON, type MailTemplate, Svg, Toggle, previewOf, useEmailPerms, useFail } from "./emailClient";

type Lists = { published: MailTemplate[]; custom: MailTemplate[] };

export default function EmailTemplatesView() {
  const fail = useFail();
  const perm = useEmailPerms();
  const router = useRouter();
  const [lists, setLists] = useState<Lists | null>(null);
  const [category, setCategory] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<MailTemplate | null>(null);
  const [sending, setSending] = useState<MailTemplate | null>(null);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);

  const load = useCallback(async () => {
    try {
      setLists(await api<Lists>("GET", `/admin/api/email-templates${category ? `?category=${category}` : ""}`));
      setError(null);
    } catch (e) {
      setError(fail(e));
    }
  }, [category, fail]);

  useEffect(() => {
    void load();
  }, [load]);

  /** The template each automatic category actually uses: the newest published one. */
  const inUse = useMemo(() => {
    const seen = new Set<string>();
    const ids = new Set<string>();
    for (const t of lists?.published ?? []) {
      if (!seen.has(t.category)) {
        seen.add(t.category);
        ids.add(t.id);
      }
    }
    return ids;
  }, [lists]);

  async function publish(t: MailTemplate, published: boolean) {
    try {
      await api("PATCH", `/admin/api/email-templates/${t.id}/publish`, { published });
      await load();
    } catch (e) {
      setError(fail(e));
    }
  }

  function remove(t: MailTemplate) {
    setDialog({
      title: `Delete ${t.name}?`,
      message: t.published && isAuto(t.category) ? "It's published: NoKard stops sending it (an older published one of the same category takes over, if any)." : "This can't be undone.",
      confirmLabel: "Delete",
      danger: true,
      onConfirm: async () => {
        try {
          await api("DELETE", `/admin/api/email-templates/${t.id}`);
          await load();
        } catch (e) {
          return fail(e);
        }
      },
    });
  }

  const AUTO = CATEGORIES.filter((c) => c.group === "auto");
  const missing = CATEGORIES.filter((c) => c.group === "auto" && !(lists?.published ?? []).some((t) => t.category === c.value));

  const table = (rows: MailTemplate[], empty: string) => (
    <section className="card list">
      <table className="tpl-table">
        <colgroup>
          <col className="c-name" />
          <col className="c-cat" />
          <col className="c-pub" />
          <col className="c-date" />
          <col className="c-act" />
        </colgroup>
        <thead>
          <tr>
            <th>Name</th>
            <th>Category</th>
            <th>Published</th>
            <th>Changed</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {!rows.length && (
            <tr>
              <td colSpan={5} className="empty-row">
                {lists ? empty : "Loading…"}
              </td>
            </tr>
          )}
          {rows.map((t) => (
            <tr key={t.id}>
              <td>
                <Link className="user-name-link" href={`/admin/email/templates/${t.id}`}>
                  <strong>{t.name}</strong>
                </Link>
                <div className="name">{t.subject}</div>
              </td>
              <td>
                {isAuto(t.category) && (
                  <span className="bolt" title="Sent automatically" aria-label="Sent automatically">
                    ⚡{" "}
                  </span>
                )}
                {categoryLabel(t.category)}
                {t.published && isAuto(t.category) && (
                  <span className={inUse.has(t.id) ? "badge on" : "badge off"} style={{ marginLeft: 8 }} title={inUse.has(t.id) ? "The newest published one: this is what's sent." : "A newer published template of this category is used instead."}>
                    {inUse.has(t.id) ? "IN USE" : "NOT USED"}
                  </span>
                )}
              </td>
              <td>
                <Toggle on={t.published} label={`${t.name} published`} disabled={!perm.edit} onChange={(on) => publish(t, on)} />
              </td>
              <td className="muted">{fmtDate(t.updated)}</td>
              <td>
                <div className="actions">
                  <button onClick={() => setPreview(t)}>Preview</button>
                  {perm.edit && <button onClick={() => router.push(`/admin/email/templates/${t.id}`)}>Edit</button>}
                  {perm.edit && <button onClick={() => setSending(t)}>Send</button>}
                  {perm.del && (
                    <button className="danger" onClick={() => remove(t)}>
                      Delete
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );

  return (
    <>
      <EmailHeader
        title="Email templates"
        sub="What NoKard sends. ⚡ categories go out on their own when something happens, using the newest published template; drafts never send."
        action={
          perm.create && (
            <button className="primary btn-icon" onClick={() => router.push(`/admin/email/templates/new${category ? `?category=${category}` : ""}`)}>
              <Svg d={ICON.plus} /> New template
            </button>
          )
        }
      />
      {error && <p className="error">{error}</p>}
      <div className="toolbar">
        <SearchSelect
          label="Category"
          allLabel="All categories"
          placeholder="Search categories…"
          value={category}
          options={CATEGORIES.map((c) => ({ value: c.value, label: `${c.group === "auto" ? "⚡ " : ""}${c.label}`, sub: c.group === "auto" ? "Automatic" : "Sent by hand" }))}
          onChange={setCategory}
        />
      </div>
      {lists && !category && (
        <section className="card auto-card">
          <div className="card-head">
            <div>
              <h2>⚡ Automatic emails</h2>
              <p className="muted">
                {missing.length
                  ? `${AUTO.length - missing.length} of ${AUTO.length} set up. The others aren't sent until a template for them is published.`
                  : "All set up. Each one uses the newest published template of its category."}
              </p>
            </div>
          </div>
          <div className="auto-grid">
            {AUTO.map((c) => {
              const live = lists.published.find((t) => t.category === c.value);
              return (
                <div key={c.value} className={live ? "auto-tile live" : "auto-tile"}>
                  <div className="auto-tile-top">
                    <strong>{c.label}</strong>
                    <span className={live ? "badge on" : "badge off"}>{live ? "LIVE" : "OFF"}</span>
                  </div>
                  <small>{c.when}</small>
                  {live ? (
                    <button className="link auto-link" onClick={() => router.push(`/admin/email/templates/${live.id}`)}>
                      {live.name} →
                    </button>
                  ) : (
                    perm.create && (
                      <button className="link auto-link" onClick={() => router.push(`/admin/email/templates/new?category=${c.value}`)}>
                        + Create template
                      </button>
                    )
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
      <h2 className="section-title">
        Published <span className="tab-count">{lists?.published.length ?? 0}</span>
      </h2>
      {table(lists?.published ?? [], "Nothing published yet. Publish a template to start sending it.")}
      <h2 className="section-title">
        Custom (drafts) <span className="tab-count">{lists?.custom.length ?? 0}</span>
      </h2>
      {table(lists?.custom ?? [], "No drafts.")}
      {preview && <PreviewDialog template={preview} onClose={() => setPreview(null)} />}
      {sending && <SendDialog template={sending} onClose={() => setSending(null)} />}
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

export function PreviewDialog({ template, onClose }: { template: Pick<MailTemplate, "name" | "subject" | "body" | "blocks" | "footer">; onClose: () => void }) {
  const p = previewOf(template);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog wide" role="dialog" aria-modal="true" aria-label={`Preview of ${template.name}`}>
        <h2>{template.name}</h2>
        <div className="preview-subject">
          <span className="muted">Subject: </span>
          {p.subject}
        </div>
        <EmailFrame html={p.html} title="Email preview" height="60vh" />
        <p className="muted small-line">With sample values. Real emails use each person&apos;s details.</p>
        <div className="dialog-actions">
          <button onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

type SendResult = { sent: number; scheduled: number; failed: number; skipped: number; errors: { username: string; error: string }[] };

/** Pick the users, add CC/BCC if needed, send. Then: how many were sent, scheduled, failed and skipped. */
export function SendDialog({ template, onClose }: { template: MailTemplate; onClose: () => void }) {
  const fail = useFail();
  const [users, setUsers] = useState<User[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [cc, setCc] = useState(template.defaultCc ?? "");
  const [bcc, setBcc] = useState(template.defaultBcc ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SendResult | null>(null);

  useEffect(() => {
    api<{ users: User[] }>("GET", "/admin/api/users").then(
      (r) => setUsers(r.users.filter((u) => !u.removedAt)),
      (e) => setError(fail(e)),
    );
  }, [fail]);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      setResult(await api<SendResult>("POST", `/admin/api/email-templates/${template.id}/send`, { usernames: picked, cc, bcc }));
    } catch (e) {
      setError(fail(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="dialog wide" role="dialog" aria-modal="true" aria-labelledby="send-title">
        <h2 id="send-title">Send “{template.name}”</h2>
        {result ? (
          <>
            <div className="result-grid">
              <div>
                <strong>{result.sent}</strong>Sent
              </div>
              <div>
                <strong>{result.scheduled}</strong>Scheduled
              </div>
              <div>
                <strong className={result.failed ? "bad" : undefined}>{result.failed}</strong>Failed
              </div>
              <div>
                <strong>{result.skipped}</strong>Skipped
              </div>
            </div>
            {result.skipped > 0 && <p className="muted small-line">Skipped: no valid email address.</p>}
            {result.errors.map((x) => (
              <p key={x.username} className="small-error">
                {x.username}: {x.error}
              </p>
            ))}
            {result.failed > 0 && <p className="muted small-line">Failed emails are in Logs, where they can be sent again.</p>}
            <div className="dialog-actions">
              <button className="primary" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            {!template.published && <p className="notice card">This template is a draft. Sending it by hand works; NoKard won&apos;t send it on its own.</p>}
            <div className="field-block">
              <span className="field-label">To</span>
              <MultiSearchSelect
                label="Recipients"
                emptyText={users ? "Choose who gets this email…" : "Loading users…"}
                placeholder="Search name, username or email…"
                values={picked}
                options={(users ?? []).map((u) => ({ value: u.username, label: u.name || u.username, sub: u.email ?? "no email", disabled: !u.email }))}
                onChange={setPicked}
              />
            </div>
            <div className="grid">
              <label>
                CC
                <input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="Optional, comma-separated" />
              </label>
              <label>
                BCC
                <input value={bcc} onChange={(e) => setBcc(e.target.value)} placeholder="Optional, comma-separated" />
              </label>
            </div>
            <p className="muted small-line">
              One email per person, through routing: if a rule for {categoryLabel(template.category)} sets a later time, they&apos;re scheduled.
            </p>
            {error && <p className="error">{error}</p>}
            <div className="dialog-actions">
              <button onClick={onClose} disabled={busy}>
                Cancel
              </button>
              <button className="primary" onClick={send} disabled={busy || !picked.length}>
                {busy ? "Sending…" : `Send to ${picked.length.toLocaleString("en-IN")}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
