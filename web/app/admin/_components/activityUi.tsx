"use client";

/** Pieces shared by User activity's list and a user's activity page. */
import { type ActivityUser, STEPS, type StepKey } from "@/lib/activityNames";

export const PLANS = [
  { key: "free", label: "On free scans" },
  { key: "none", label: "Free scans used up" },
  { key: "active", label: "Plan active" },
  { key: "expired", label: "Plan expired" },
  { key: "unlimited", label: "Unlimited account" },
] as const;
export const OUTCOMES = [
  { key: "reached", label: "Spoke to them" },
  { key: "no_answer", label: "No answer" },
  { key: "will_return", label: "Will use it again" },
  { key: "issue", label: "Has an issue" },
  { key: "not_interested", label: "Not interested" },
  { key: "other", label: "Other" },
] as const;
export const VIA = [
  { key: "call", label: "Call" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "email", label: "Email" },
  { key: "other", label: "Other" },
] as const;
export const outcomeLabel = (k: unknown) => OUTCOMES.find((o) => o.key === k)?.label ?? "";
export const viaLabel = (k: unknown) => VIA.find((o) => o.key === k)?.label ?? "";
export const planLabel = (u: ActivityUser) => (u.plan === "active" ? (u.planName ?? "Plan") : (PLANS.find((p) => p.key === u.plan)?.label ?? ""));
export const stepLabel = (k: StepKey | null) => STEPS.find((s) => s.key === k)?.label ?? "";
export const stepIndex = (k: StepKey) => STEPS.findIndex((s) => s.key === k);

export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
export function ago(iso: string | null): string {
  if (!iso) return "never";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 60 ? `${d} day${d === 1 ? "" : "s"} ago` : `${Math.round(d / 30)} months ago`;
}

export const I = {
  phone:
    "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z",
  chat: "M21 11.5a8.4 8.4 0 0 1-9 8.4 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7a8.5 8.5 0 1 1 16.1-3.8z",
  mail: "M3 5h18v14H3zM3 7l9 6 9-6",
  download: "M12 3v12M7 10l5 5 5-5M4 21h16",
  check: "M20 6L9 17l-5-5",
  note: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  back: "M19 12H5M12 19l-7-7 7-7",
};

export function Svg({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

/** Call, WhatsApp and email buttons (only those the user has details for). */
export function ContactButtons({ u }: { u: ActivityUser }) {
  return (
    <div className="act-contact">
      {u.phone && (
        <>
          <a href={`tel:${u.phone}`} title={`Call ${u.phone}`} aria-label={`Call ${u.phone}`}>
            <Svg d={I.phone} />
          </a>
          <a
            href={`https://wa.me/${u.phone.replace(/[^0-9]/g, "")}`}
            target="_blank"
            rel="noopener"
            title={`WhatsApp ${u.phone}`}
            aria-label={`WhatsApp ${u.phone}`}
            className="wa"
          >
            <Svg d={I.chat} />
          </a>
        </>
      )}
      {u.email && (
        <a href={`mailto:${u.email}`} title={`Email ${u.email}`} aria-label={`Email ${u.email}`}>
          <Svg d={I.mail} />
        </a>
      )}
      {!u.phone && !u.email && <span className="muted-cell">—</span>}
    </div>
  );
}

/** "11 days" (coloured by how long), with the date they were last active. */
export function InactiveBadge({ u }: { u: ActivityUser }) {
  if (u.daysInactive === null) return <span className="act-inactive never">Never active</span>;
  const cls = u.daysInactive === 0 ? "today" : u.daysInactive <= 7 ? "week" : u.daysInactive <= 30 ? "month" : "gone";
  return (
    <div className="act-last">
      <span className={`act-inactive ${cls}`}>{u.daysInactive === 0 ? "Active today" : `${u.daysInactive} day${u.daysInactive === 1 ? "" : "s"}`}</span>
      <small>{u.lastActive ? fmtDate(u.lastActive) : ""}</small>
    </div>
  );
}

/** Six dots for the journey, filled up to the furthest step, with its name and what's next. */
export function StepMeter({ u }: { u: ActivityUser }) {
  const at = stepIndex(u.furthest);
  return (
    <div className="act-meter" title={STEPS.map((s) => `${u.steps[s.key] ? "✓" : "○"} ${s.label}`).join("\n")}>
      <span className="act-dots">
        {STEPS.map((s, i) => (
          <span key={s.key} className={u.steps[s.key] ? "on" : i === at + 1 ? "next" : ""} />
        ))}
      </span>
      <span className="act-meter-label">{stepLabel(u.furthest)}</span>
      <small>{u.next ? `Next: ${stepLabel(u.next)}` : "Completed the journey"}</small>
    </div>
  );
}
