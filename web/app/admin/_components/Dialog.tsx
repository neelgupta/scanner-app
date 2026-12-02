"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";

/** An in-page confirmation dialog (replaces the browser's confirm/prompt boxes). */
export type DialogSpec = {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  /** Optional text field (rename, custom password). */
  input?: { label: string; initial?: string; placeholder?: string; type?: "text" | "password-optional" };
  /** Optional drop-down (choose a plan); its value is passed to onConfirm. */
  select?: { label: string; options: { value: string; label: string }[] };
  /** Return an error message to keep the dialog open, or nothing to close it. */
  onConfirm: (value: string) => Promise<string | void> | string | void;
};

export function Dialog({ spec, onClose }: { spec: DialogSpec; onClose: () => void }) {
  const [value, setValue] = useState(spec.input?.initial ?? spec.select?.options[0]?.value ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const firstField = useRef<HTMLInputElement & HTMLButtonElement>(null);
  const selectField = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    (firstField.current ?? selectField.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function confirm(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const problem = await spec.onConfirm(value);
      if (problem) setError(problem);
      else onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" onSubmit={confirm}>
        <h2 id="dialog-title">{spec.title}</h2>
        <p className="muted">{spec.message}</p>
        {spec.input && (
          <label>
            {spec.input.label}
            <input
              ref={firstField}
              value={value}
              placeholder={spec.input.placeholder}
              autoComplete={spec.input.type === "password-optional" ? "new-password" : "off"}
              maxLength={200}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
        )}
        {spec.select && (
          <label>
            {spec.select.label}
            <select className="field" ref={selectField} value={value} onChange={(e) => setValue(e.target.value)}>
              {spec.select.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {error && <p className="error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={onClose} disabled={busy} ref={spec.input || spec.select ? undefined : firstField}>
            Cancel
          </button>
          <button type="submit" className={spec.danger ? "danger-fill" : "primary"} disabled={busy}>
            {busy ? "Working…" : spec.confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
