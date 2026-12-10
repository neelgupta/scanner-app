"use client";

/**
 * A dropdown with a search box, for lists too long for a plain <select> (users). Looks like the other selects;
 * opening it shows a search field and the matches (the first 50, so thousands of options stay fast).
 * Keyboard: ↑/↓ to move, Enter to pick, Esc to close.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";

export type SearchOption = { value: string; label: string; sub?: string };

const LIMIT = 50;

export function SearchSelect({
  value,
  options,
  onChange,
  allLabel,
  emptyText = "Select…",
  noOptions = "Nothing to choose",
  placeholder = "Search…",
  label,
  block,
}: {
  value: string;
  options: SearchOption[];
  onChange: (value: string) => void;
  /** The "no filter" choice at the top, e.g. "All users" (value ""). Leave out when a choice is required. */
  allLabel?: string;
  /** Shown in the field while nothing is chosen (only without allLabel). */
  emptyText?: string;
  /** Shown in the list when there are no options at all. */
  noOptions?: string;
  placeholder?: string;
  /** Read out by screen readers, e.g. "User". */
  label: string;
  /** Full width, with the list opening in place below it (for forms and dialogs). */
  block?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();

  const current = options.find((o) => o.value === value);
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    const all = t ? options.filter((o) => `${o.label} ${o.sub ?? ""}`.toLowerCase().includes(t)) : options;
    return all;
  }, [q, options]);
  const shown = matches.slice(0, LIMIT);
  // Row 0 is the "All …" choice (hidden while searching).
  const top: SearchOption[] = allLabel === undefined ? [] : [{ value: "", label: allLabel }];
  const rows: SearchOption[] = q.trim() ? shown : [...top, ...shown];
  const shownText = current?.label ?? (value ? value : (allLabel ?? emptyText));

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => wrap.current && !wrap.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${cursor}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  function show() {
    setQ("");
    setCursor(Math.max(0, value ? [...top, ...options.slice(0, LIMIT)].findIndex((r) => r.value === value) : 0));
    setOpen(true);
  }

  function pick(v: string) {
    onChange(v);
    setOpen(false);
  }

  function key(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(rows.length - 1, c + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(0, c - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (rows[cursor]) pick(rows[cursor].value);
    } else if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
    }
  }

  return (
    <div className={block ? "ss block" : "ss"} ref={wrap}>
      <button
        type="button"
        className={value ? "ss-btn set" : "ss-btn"}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${shownText}`}
        onClick={() => (open ? setOpen(false) : show())}
      >
        <span className={current || value || allLabel !== undefined ? "ss-value" : "ss-value empty"}>{shownText}</span>
        <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className={block ? "ss-pop inline" : "ss-pop"}>
          <div className="ss-search">
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <input
              autoFocus
              value={q}
              placeholder={placeholder}
              onChange={(e) => {
                setQ(e.target.value);
                setCursor(0);
              }}
              onKeyDown={key}
              role="combobox"
              aria-expanded="true"
              aria-controls={id}
              aria-activedescendant={rows[cursor] ? `${id}-${cursor}` : undefined}
              aria-label={`Search ${label.toLowerCase()}`}
            />
          </div>
          <ul className="ss-list" role="listbox" id={id} ref={list}>
            {rows.map((o, i) => (
              <li
                key={o.value || "__all"}
                id={`${id}-${i}`}
                data-i={i}
                role="option"
                aria-selected={o.value === value}
                className={[i === cursor ? "on" : "", o.value === value ? "picked" : "", o.value === "" ? "all" : ""].join(" ")}
                onMouseEnter={() => setCursor(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o.value);
                }}
              >
                <span className="ss-label">{o.label}</span>
                {o.sub && <span className="ss-sub">{o.sub}</span>}
                {o.value === value && (
                  <svg className="ss-tick" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12l5 5 9-10" />
                  </svg>
                )}
              </li>
            ))}
            {!shown.length && <li className="ss-empty">{q.trim() ? `No match for “${q.trim()}”` : noOptions}</li>}
          </ul>
          {matches.length > LIMIT && (
            <div className="ss-more">
              Showing {LIMIT} of {matches.length.toLocaleString("en-IN")}: type to narrow down
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export type MultiOption = SearchOption & { disabled?: boolean };

/**
 * The same picker for choosing many (e.g. who an email goes to). The field shows the chosen ones as chips; opening it
 * shows the search box and the list with ticks, plus "Select all matching" for everyone the search finds.
 * The list opens in place (not floating), so it works inside dialogs.
 */
export function MultiSearchSelect({
  values,
  options,
  onChange,
  label,
  placeholder = "Search…",
  emptyText = "Choose…",
}: {
  values: string[];
  options: MultiOption[];
  onChange: (values: string[]) => void;
  label: string;
  placeholder?: string;
  emptyText?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const chosen = useMemo(() => new Set(values), [values]);
  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);

  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? options.filter((o) => `${o.label} ${o.sub ?? ""}`.toLowerCase().includes(t)) : options;
  }, [q, options]);
  const shown = matches.slice(0, LIMIT);
  const pickable = matches.filter((o) => !o.disabled);
  const allPicked = pickable.length > 0 && pickable.every((o) => chosen.has(o.value));

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => wrap.current && !wrap.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${cursor}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  function toggle(v: string) {
    const o = byValue.get(v);
    if (!o || o.disabled) return;
    onChange(chosen.has(v) ? values.filter((x) => x !== v) : [...values, v]);
  }

  function toggleAll() {
    if (allPicked) {
      const drop = new Set(pickable.map((o) => o.value));
      onChange(values.filter((v) => !drop.has(v)));
    } else {
      onChange([...values, ...pickable.map((o) => o.value).filter((v) => !chosen.has(v))]);
    }
  }

  function key(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(shown.length - 1, c + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(0, c - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown[cursor]) toggle(shown[cursor].value);
    } else if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
    }
  }

  const CHIPS = 8;

  return (
    <div className="ss ss-multi" ref={wrap}>
      <div
        className={open ? "ss-field open" : "ss-field"}
        role="button"
        tabIndex={0}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${values.length} chosen`}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " " || e.key === "ArrowDown")) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <div className="ss-chips">
          {!values.length && <span className="ss-placeholder">{emptyText}</span>}
          {values.slice(0, CHIPS).map((v) => (
            <span key={v} className="ss-chip">
              {byValue.get(v)?.label ?? v}
              <button
                type="button"
                aria-label={`Remove ${byValue.get(v)?.label ?? v}`}
                onClick={(e) => {
                  e.stopPropagation();
                  toggle(v);
                }}
              >
                ×
              </button>
            </span>
          ))}
          {values.length > CHIPS && <span className="ss-chip more">+{(values.length - CHIPS).toLocaleString("en-IN")} more</span>}
        </div>
        <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </div>
      {open && (
        <div className="ss-pop inline">
          <div className="ss-search">
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <input
              autoFocus
              value={q}
              placeholder={placeholder}
              onChange={(e) => {
                setQ(e.target.value);
                setCursor(0);
              }}
              onKeyDown={key}
              role="combobox"
              aria-expanded="true"
              aria-controls={id}
              aria-activedescendant={shown[cursor] ? `${id}-${cursor}` : undefined}
              aria-label={`Search ${label.toLowerCase()}`}
            />
          </div>
          <div className="ss-bulk">
            <label className="check">
              <input type="checkbox" checked={allPicked} onChange={toggleAll} disabled={!pickable.length} />
              {q.trim() ? "Select all matching" : "Select all"} ({pickable.length.toLocaleString("en-IN")})
            </label>
            {values.length > 0 && (
              <button type="button" className="link" onClick={() => onChange([])}>
                Clear ({values.length.toLocaleString("en-IN")})
              </button>
            )}
          </div>
          <ul className="ss-list" role="listbox" aria-multiselectable="true" id={id} ref={list}>
            {shown.map((o, i) => (
              <li
                key={o.value}
                id={`${id}-${i}`}
                data-i={i}
                role="option"
                aria-selected={chosen.has(o.value)}
                aria-disabled={o.disabled || undefined}
                className={[i === cursor ? "on" : "", o.disabled ? "disabled" : ""].join(" ")}
                onMouseEnter={() => setCursor(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  toggle(o.value);
                }}
              >
                <span className={chosen.has(o.value) ? "ss-box checked" : "ss-box"} aria-hidden="true" />
                <span className="ss-label">{o.label}</span>
                {o.sub && <span className="ss-sub">{o.sub}</span>}
              </li>
            ))}
            {!shown.length && <li className="ss-empty">{q.trim() ? `No match for “${q.trim()}”` : "Nothing to choose"}</li>}
          </ul>
          {matches.length > LIMIT && (
            <div className="ss-more">
              Showing {LIMIT} of {matches.length.toLocaleString("en-IN")}: type to narrow down, or use Select all
            </div>
          )}
        </div>
      )}
    </div>
  );
}
