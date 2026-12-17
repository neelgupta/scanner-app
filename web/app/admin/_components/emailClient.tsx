"use client";

/** Shared by the Email pages (templates, mail accounts, routing, logs): types, tabs, a switch and the preview. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { MailAccount } from "@/lib/mailAccounts";
import type { MailLog, RoutingRule, Scheduled } from "@/lib/mailSend";
import { type Block, SAMPLE_VALUES, renderTemplate, wrapLayout } from "@/lib/mailShared";
import type { MailTemplate } from "@/lib/mailTemplates";
import { Expired, can, seesAll, useAdmin } from "./client";

export type { Block, MailAccount, MailLog, MailTemplate, RoutingRule, Scheduled };

/** An Email page's heading (its pages are listed under Email in the sidebar). */
export function EmailHeader({ title, sub, action }: { title: string; sub: string; action?: React.ReactNode }) {
  return (
    <div className="head">
      <div>
        <h1>{title}</h1>
        <p className="muted">{sub}</p>
      </div>
      {action}
    </div>
  );
}

/** An on/off switch (a checkbox underneath, so keyboards and screen readers work). */
export function Toggle({ on, label, disabled, onChange }: { on: boolean; label: string; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="switch" title={label}>
      <input type="checkbox" role="switch" checked={on} aria-label={label} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden="true" />
    </label>
  );
}

/** Errors from the API: an expired login goes back to the login screen; anything else is returned to show. */
/** What the signed-in person's role lets them do on the Email pages. */
export function useEmailPerms() {
  const { me } = useAdmin();
  return { create: can(me, "email", "create"), edit: can(me, "email", "edit"), del: can(me, "email", "delete"), all: seesAll(me, "email") };
}

export function useFail() {
  const { onExpired } = useAdmin();
  return useCallback(
    (e: unknown): string => {
      if (e instanceof Expired) {
        onExpired(e.message);
        return e.message;
      }
      return (e as Error).message;
    },
    [onExpired],
  );
}

/** Where an image block's picture is, in the admin panel's preview. */
export const previewImageUrl = (b: Block) =>
  b.imageSource === "custom" ? (b.customImage ? `${location.origin}/mail-image/${b.customImage}` : null) : `${location.origin}/mail-image/brand`;

/** The email as a recipient would get it, filled in with sample values. */
export function previewOf(t: Pick<MailTemplate, "subject" | "body" | "blocks" | "footer">) {
  const r = renderTemplate(t, SAMPLE_VALUES, previewImageUrl);
  return { subject: r.subject, html: wrapLayout(r.html) };
}

/**
 * The email in a sandboxed frame: no scripts, no navigation. With `fit`, the frame grows to the email's height
 * (allow-same-origin lets this page measure it; without allow-scripts nothing in the email can run).
 */
export function EmailFrame({ html, title, height, fit, width }: { html: string; title: string; height?: string; fit?: boolean; width?: number }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [h, setH] = useState<number | null>(null);
  const measure = () => {
    const doc = ref.current?.contentDocument;
    if (fit && doc?.body) setH(Math.max(200, doc.documentElement.scrollHeight));
  };
  // A narrower frame (phone view) makes the email taller: measure again.
  useEffect(measure, [width]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <iframe
      ref={ref}
      className="preview-frame"
      title={title}
      sandbox="allow-popups allow-same-origin"
      srcDoc={html}
      onLoad={measure}
      style={{ height: fit ? (h ?? 400) : height, width: width ?? "100%", margin: width ? "0 auto" : undefined }}
    />
  );
}

/** The preview inside an inbox-style card: who it's from, who it's to, the subject, then the email. */
export function InboxPreview({ subject, html, width }: { subject: string; html: string; width?: number }) {
  return (
    <div className="inbox">
      <div className="inbox-head">
        <span className="inbox-avatar" aria-hidden="true">
          NK
        </span>
        <div>
          <div className="inbox-from">NoKard</div>
          <div className="inbox-to">to: Asha Patel &lt;asha@example.com&gt;</div>
          <div className="inbox-subject">{subject || <span className="muted">(no subject)</span>}</div>
        </div>
      </div>
      <EmailFrame html={html} title="Email preview" fit width={width} />
    </div>
  );
}

/** A file → base64 (no "data:…," prefix), for uploads. */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(new Error("Couldn't read that file."));
    r.readAsDataURL(file);
  });
}

export const fmtDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";

export const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export const ICON = {
  mail: "M3 5h18v14H3zM3 7l9 6 9-6",
  sliders: "M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4",
  plug: "M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5",
  pencil: "M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z",
  trash: "M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6",
  check: "M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4L12 14l-3-3",
  circle: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  send: "M22 2L11 13M22 2l-7 20-4-9-9-4z",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",
};

export function Svg({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

/** A centred dialog with a title, a line under it, a ✕, its content and (optionally) a footer. */
export function Modal({ title, sub, onClose, children, footer, busy }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; busy?: boolean }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [busy, onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-head">
          <div>
            <h2 id="modal-title">{title}</h2>
            {sub && <p className="muted">{sub}</p>}
          </div>
          <button type="button" className="modal-x" aria-label="Close" onClick={onClose} disabled={busy}>
            <Svg d={ICON.close} size={18} />
          </button>
        </div>
        {children}
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}
