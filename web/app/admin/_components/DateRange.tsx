"use client";

/** The date range menu shared by the Dashboard and AI usage pages (kept in the address: ?range=7d, or custom). */
import { useEffect, useRef, useState } from "react";

// ---------- Date range ----------

export const PRESETS = [
  { key: "today", label: "Today", days: 1 },
  { key: "7d", label: "Last 7 days", days: 7 },
  { key: "14d", label: "Last 14 days", days: 14 },
  { key: "30d", label: "Last 30 days", days: 30 },
  { key: "90d", label: "Last 90 days", days: 90 },
] as const;
export const DEFAULT_RANGE = "14d";
export type Preset = { key: string; label: string; days: number };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Local calendar date "YYYY-MM-DD". */
export function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return ymd(d);
}

export type Range = { key: string; from: string; to: string; label: string };

/**
 * The range from the address: ?range=7d, or ?range=custom&from=…&to=… (default: last 14 days). A page with its own
 * presets (Reports) passes them and its default.
 */
export function rangeFromParams(params: URLSearchParams, presets: readonly Preset[] = PRESETS, fallback: string = DEFAULT_RANGE): Range {
  const key = params.get("range") ?? fallback;
  const preset = presets.find((p) => p.key === key);
  if (preset) return { key, from: daysAgo(preset.days - 1), to: daysAgo(0), label: preset.label };
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  if (key === "custom" && DATE.test(from) && DATE.test(to) && from <= to) {
    return { key, from, to, label: `${longDay(from)} – ${longDay(to)}` };
  }
  const d = presets.find((p) => p.key === fallback) ?? presets[0];
  return { key: d.key, from: daysAgo(d.days - 1), to: daysAgo(0), label: d.label };
}

export const longDay = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** A 16px bold tick (an icon, so every menu row keeps the same height). */
function Check({ on }: { on: boolean }) {
  return (
    <svg className="tick" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      {on && <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

/** Date range menu: presets as rows (the chosen one ticked), custom range at the bottom. */
export function DateFilter({
  range,
  earliest,
  onChange,
  presets = PRESETS,
}: {
  range: Range;
  earliest: string;
  onChange: (r: { key: string; from?: string; to?: string }) => void;
  presets?: readonly Preset[];
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [problem, setProblem] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const today = ymd(new Date());

  useEffect(() => {
    if (!open) return;
    setFrom(range.from);
    setTo(range.to);
    setProblem(null);
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, range.from, range.to]);

  const applyCustom = () => {
    if (!from || !to) return setProblem("Pick both dates.");
    if (from > to) return setProblem("The start date is after the end date.");
    if (to > today) return setProblem("The end date can't be in the future.");
    if (from < earliest) return setProblem(`Counts go back to ${longDay(earliest)}.`);
    onChange({ key: "custom", from, to });
    setOpen(false);
  };

  return (
    <div className="datefilter" ref={ref}>
      <button className="datefilter-btn" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path
            fill="currentColor"
            d="M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 16H5V10h14v10zm0-12H5V6h14v2z"
          />
        </svg>
        {range.label}
        <svg className="chev-down" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="datefilter-menu" role="menu">
          {presets.map((p) => (
            <button
              key={p.key}
              role="menuitemradio"
              aria-checked={range.key === p.key}
              className={range.key === p.key ? "preset on" : "preset"}
              onClick={() => {
                onChange({ key: p.key });
                setOpen(false);
              }}
            >
              <Check on={range.key === p.key} />
              {p.label}
            </button>
          ))}
          <div className="custom">
            <div className="custom-title">
              <Check on={range.key === "custom"} />
              Custom range
            </div>
            <div className="custom-row">
              <label>
                From
                <input type="date" value={from} min={earliest} max={today} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label>
                To
                <input type="date" value={to} min={earliest} max={today} onChange={(e) => setTo(e.target.value)} />
              </label>
            </div>
            {problem && <p className="error small-error">{problem}</p>}
            <button className="primary apply" onClick={applyCustom}>
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

