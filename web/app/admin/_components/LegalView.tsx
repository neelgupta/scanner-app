"use client";

/**
 * Legal pages: the Terms & Conditions and the Privacy Policy, written here in a document-style editor. Saving
 * publishes the page at /terms or /privacy, which the login and sign-up screens (web and app) and the app's My Plan
 * page link to. Left: the two pages, the placeholders (click to insert) and the starter text; right: the editor.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { LEGAL_TOKENS, cleanLegalHtml } from "@/lib/legal";
import { DEFAULT_LEGAL } from "@/lib/legalDefaults";
import { Expired, api, can, useAdmin } from "./client";
import { RichText, type RichTextHandle } from "./RichText";

type Key = "terms" | "privacy";
type Page = { key: Key; title: string; url: string; html: string; updated: string | null; updatedBy: string | null; isDefault: boolean };
type Details = { company: string | null; hasContact: boolean; freeScans: number };

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

const ICON = {
  terms: "M14 3H6v18h12V7zM14 3v4h4M9 12h6M9 16h6M9 8h2",
  privacy: "M12 2l8 3v6c0 5-3.4 9.3-8 11-4.6-1.7-8-6-8-11V5zM9 12l2 2 4-4",
  eye: "M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01",
  reset: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5",
  braces: "M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5a2 2 0 0 0 2 2h1M16 3h1a2 2 0 0 1 2 2v5a2 2 0 0 0 2 2 2 2 0 0 0-2 2v5a2 2 0 0 1-2 2h-1",
  check: "M20 6L9 17l-5-5",
};

function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

/** The short label of the placeholder ("company" for {{company}}). */
const tokenName = (t: string) => t.replace(/[{}]/g, "").replace("_", " ");

export default function LegalView() {
  const { me, onExpired } = useAdmin();
  const canEdit = can(me, "legal", "edit");
  const [pages, setPages] = useState<Page[] | null>(null);
  const [details, setDetails] = useState<Details | null>(null);
  const [tab, setTab] = useState<Key>("terms");
  /** What's in each editor now, when it differs from what's saved. */
  const [drafts, setDrafts] = useState<Partial<Record<Key, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState<Key | null>(null);
  /** Bumped to reload the editor (Discard changes, Reset to starter text). */
  const [resets, setResets] = useState(0);
  const editor = useRef<RichTextHandle>(null);

  const fail = useCallback((e: unknown) => (e instanceof Expired ? onExpired(e.message) : setError((e as Error).message)), [onExpired]);

  useEffect(() => {
    api<{ pages: Page[]; details: Details }>("GET", "/admin/api/legal")
      .then((r) => {
        setPages(r.pages);
        setDetails(r.details);
      })
      .catch(fail);
  }, [fail]);

  const dirty = Object.keys(drafts).length > 0;
  // Leaving with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // "Saved" shows for a few seconds.
  useEffect(() => {
    if (!justSaved) return;
    const t = setTimeout(() => setJustSaved(null), 4000);
    return () => clearTimeout(t);
  }, [justSaved]);

  if (!pages) return <p className="muted">{error ?? "Loading…"}</p>;
  const page = pages.find((p) => p.key === tab)!;
  const draft = drafts[tab];

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ page: Page }>("PUT", "/admin/api/legal", { key: tab, html: draft ?? page.html });
      setPages((ps) => ps!.map((p) => (p.key === tab ? { ...p, ...r.page } : p)));
      setDrafts(({ [tab]: _, ...rest }) => rest);
      setJustSaved(tab);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  /** Puts the starter text in the editor (saved only with Save & publish). */
  function loadStarter() {
    setDrafts((d) => ({ ...d, [tab]: DEFAULT_LEGAL[tab] }));
    setResets((n) => n + 1);
  }

  function discard() {
    setDrafts(({ [tab]: _, ...rest }) => rest);
    setResets((n) => n + 1);
  }

  const status = (p: Page): { label: string; cls: string } =>
    drafts[p.key] !== undefined
      ? { label: "Unsaved", cls: "warn" }
      : p.isDefault
        ? { label: "Starter text", cls: "info" }
        : p.html
          ? { label: "Published", cls: "ok" }
          : { label: "Empty", cls: "off" };

  const statusLine =
    draft !== undefined
      ? "Unsaved changes"
      : justSaved === tab
        ? "Saved and published"
        : page.isDefault
          ? "Starter text · not saved yet"
          : page.html && page.updated
            ? `Published ${when(page.updated)}${page.updatedBy ? ` · by ${page.updatedBy}` : ""}`
            : "Empty: the public page says it hasn't been published";

  const notes = [
    ...(page.isDefault
      ? ["This is starter text written for NoKard and already live. Read it through, adjust refunds and jurisdiction for your business, then Save & publish. Have a lawyer review it."]
      : []),
    ...(details && !details.hasContact
      ? [`No contact email or phone yet, so the Contact section says details will be published soon.${details.company ? "" : " The pages also say \u201cNoKard\u201d instead of your legal business name."}`]
      : []),
  ];

  return (
    <section className="legal">
      <div className="head legal-head">
        <div>
          <div className="legal-eyebrow">Legal pages</div>
          <h1>{page.title}</h1>
          <p className={`muted legal-status ${draft !== undefined ? "warn" : justSaved === tab ? "ok" : ""}`}>
            {justSaved === tab && draft === undefined && <Icon d={ICON.check} size={14} />}
            {statusLine}
          </p>
        </div>
        <div className="legal-actions">
          {canEdit && draft !== undefined && (
            <button type="button" className="link" onClick={discard} disabled={busy}>
              Discard
            </button>
          )}
          <button type="button" className="btn-icon" onClick={() => window.open(page.url, "_blank", "noopener")} title="Open the public page in a new tab">
            <Icon d={ICON.eye} size={16} /> Preview
          </button>
          {canEdit && (
            <button type="button" className="primary" onClick={save} disabled={busy || (draft === undefined && !page.isDefault)}>
              {busy ? "Publishing…" : "Save & publish"}
            </button>
          )}
        </div>
      </div>

      <div className="legal-layout">
        <aside className="legal-side">
          <div className="legal-pages" role="tablist" aria-label="Page">
            {pages.map((p) => {
              const st = status(p);
              return (
                <button
                  key={p.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === p.key}
                  className={tab === p.key ? "legal-page on" : "legal-page"}
                  onClick={() => {
                    setTab(p.key);
                    setError(null);
                  }}
                >
                  <span className="legal-page-icon">
                    <Icon d={ICON[p.key]} />
                  </span>
                  <span className="legal-page-text">
                    <strong>{p.title}</strong>
                    <span className={`legal-pill ${st.cls}`}>{st.label}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {canEdit && (
            <div className="legal-panel">
              <div className="legal-panel-title">
                <Icon d={ICON.braces} size={15} /> Placeholders
              </div>
              <p>Click to insert at the cursor. They&apos;re filled in on the public page.</p>
              <div className="legal-chips">
                {LEGAL_TOKENS.map((t) => (
                  <button
                    key={t.token}
                    type="button"
                    className="legal-chip"
                    title={`${t.token}: ${t.help}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => editor.current?.insert(t.token)}
                  >
                    {tokenName(t.token)}
                  </button>
                ))}
              </div>
              <a className="legal-panel-link" href="/admin/settings#invoices">
                Edit business details →
              </a>
            </div>
          )}

          {canEdit && (
            <div className="legal-panel">
              <div className="legal-panel-title">
                <Icon d={ICON.reset} size={15} /> Starter text
              </div>
              <p>Written for NoKard: data collected, Google access, AI, payments, My network and users&apos; rights.</p>
              <button type="button" className="legal-panel-btn" onClick={loadStarter} disabled={busy || draft === DEFAULT_LEGAL[tab]}>
                Reset to starter text
              </button>
            </div>
          )}
        </aside>

        <div className="legal-main">
          {notes.length > 0 && (
            <div className="legal-alert" role="note">
              <Icon d={ICON.info} size={17} />
              <div>
                {notes.map((n) => (
                  <p key={n}>{n}</p>
                ))}
                {details && !details.hasContact && <a href="/admin/settings#invoices">Add contact details in Settings → GST invoices</a>}
              </div>
            </div>
          )}
          {error && <p className="error">{error}</p>}

          {canEdit ? (
            <div className="legal-sheet">
              <RichText
                key={`${tab}:${resets}`}
                handle={editor}
                html={draft ?? page.html}
                onChange={(html) => setDrafts((d) => (html === page.html ? (({ [tab]: _, ...rest }) => rest)(d) : { ...d, [tab]: html }))}
                label={page.title}
                documentTools
                cleanPaste={cleanLegalHtml}
              />
            </div>
          ) : (
            <div className="legal-sheet">
              {page.html ? (
                <div className="rte rte-doc" dangerouslySetInnerHTML={{ __html: page.html }} />
              ) : (
                <p className="muted legal-empty">Nothing written yet. Your role can view this page but not edit it.</p>
              )}
            </div>
          )}
          {canEdit && <p className="legal-hint">Tip: pasting from Word or Google Docs keeps headings, lists, bold and links.</p>}
        </div>
      </div>
    </section>
  );
}
