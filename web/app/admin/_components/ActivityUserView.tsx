"use client";

/**
 * One user's activity (/admin/activity/<username>): who they are and how to reach them, their journey, support notes,
 * and everything they did, newest first, a page at a time. The timeline filters (kind, channel, dates, page size) are
 * kept in the address (?group=&channel=&range=&from=&to=&size=&page=), so a view can be shared or reloaded.
 */
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { type ActivityEvent, type ActivityGroup, type ActivityUser, GROUPS, STEPS, activityLabel, groupOf, screenLabel } from "@/lib/activityNames";
import { ContactButtons, I, InactiveBadge, OUTCOMES, Svg, VIA, fmtDate, fmtTime, outcomeLabel, planLabel, viaLabel } from "./activityUi";
import { Expired, api, can, useAdmin } from "./client";
import { Pages } from "./Pages";
import { SearchSelect } from "./SearchSelect";

type Timeline = {
  user: ActivityUser;
  events: ActivityEvent[];
  total: number;
  groups: Partial<Record<ActivityGroup, number>>;
  page: number;
  size: number;
};

const RANGES = [
  { key: "", label: "All time" },
  { key: "today", label: "Today" },
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
  { key: "90d", label: "Last 90 days" },
  { key: "custom", label: "Custom dates" },
] as const;

/** YYYY-MM-DD in India time. */
const ymd = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** The from / to dates of a range preset (custom: as typed). */
function datesOf(range: string, from: string, to: string): { from?: string; to?: string } {
  if (range === "custom") return { from: from || undefined, to: to || undefined };
  const days = { today: 0, "7d": 6, "30d": 29, "90d": 89 }[range];
  if (days === undefined) return {};
  return { from: ymd(new Date(Date.now() - days * 86_400_000)), to: ymd(new Date()) };
}

export default function ActivityUserView({ username }: { username: string }) {
  const { me, onExpired } = useAdmin();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const group = (params.get("group") ?? "") as ActivityGroup | "";
  const channel = params.get("channel") ?? "";
  const range = params.get("range") ?? "";
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const size = Number(params.get("size")) || 50;
  const page = Math.max(1, Number(params.get("page")) || 1);

  const [data, setData] = useState<Timeline | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /** Changes filters in the address; any change but the page goes back to page 1. */
  const setParams = useCallback(
    (changes: Record<string, string>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(changes)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      if (!("page" in changes)) next.delete("page");
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  const fail = useCallback((e: unknown) => (e instanceof Expired ? onExpired(e.message) : setError((e as Error).message)), [onExpired]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const q = new URLSearchParams({ page: String(page), size: String(size) });
    if (group) q.set("group", group);
    if (channel) q.set("channel", channel);
    const d = datesOf(range, from, to);
    if (d.from) q.set("from", d.from);
    if (d.to) q.set("to", d.to);
    try {
      setData(await api<Timeline>("GET", `/admin/api/activity/${encodeURIComponent(username)}?${q}`));
    } catch (e) {
      fail(e);
    } finally {
      setLoading(false);
    }
  }, [username, page, size, group, channel, range, from, to, fail]);
  useEffect(() => {
    load();
  }, [load]);

  if (!data) {
    return (
      <section>
        <Link href="/admin/activity" className="back-link">
          ← User activity
        </Link>
        <p className="muted">{error ?? "Loading…"}</p>
      </section>
    );
  }

  const u = data.user;
  const pages = Math.max(1, Math.ceil(data.total / data.size));
  const first = data.total ? (data.page - 1) * data.size + 1 : 0;
  const last = Math.min(data.total, data.page * data.size);
  const allCount = Object.values(data.groups).reduce((a, b) => a + (b ?? 0), 0);
  const filtered = !!(group || channel || range);

  const days: { day: string; items: ActivityEvent[] }[] = [];
  for (const e of data.events) {
    const day = fmtDate(e.at);
    if (days.at(-1)?.day !== day) days.push({ day, items: [] });
    days.at(-1)!.items.push(e);
  }

  return (
    <section className="act-user-page">
      <Link href="/admin/activity" className="back-link">
        ← User activity
      </Link>

      <div className="card act-hero">
        <div className="act-hero-main">
          <div className="act-hero-avatar" aria-hidden="true">
            {(u.name || u.username).slice(0, 1).toUpperCase()}
          </div>
          <div>
            <h1>
              {u.name || u.username}
              {u.removed && <span className="badge off">{u.removed === "self" ? "DELETED BY USER" : "REMOVED"}</span>}
            </h1>
            <div className="muted act-hero-sub">
              {u.username} · joined {fmtDate(u.created)} {u.signupMethod === "google" ? "with Google" : "with email & password"}
            </div>
            <div className="act-hero-contact">
              {u.phone && <span>{u.phone}</span>}
              {u.email && <span>{u.email}</span>}
            </div>
          </div>
        </div>
        <ContactButtons u={u} />
        <div className="act-stats">
          <div>
            <small>Last active</small>
            <InactiveBadge u={u} />
          </div>
          <div>
            <small>Plan</small>
            <span className={`act-plan ${u.plan}`}>{planLabel(u)}</span>
          </div>
          <div>
            <small>Scans</small>
            <strong>{u.scans}</strong>
          </div>
          <div>
            <small>Contacts</small>
            <strong>{u.contacts}</strong>
          </div>
          <div>
            <small>Uses</small>
            <strong>{u.channels.length ? u.channels.map((c) => (c === "web" ? "Web panel" : "App")).join(" + ") : "—"}</strong>
          </div>
          <div>
            <small>App version</small>
            <strong>{u.appVersion ?? "—"}</strong>
          </div>
        </div>
      </div>

      <div className="act-cols">
        <aside className="act-aside">
          <div className="card">
            <h3 className="act-h">Journey</h3>
            <ol className="act-journey">
              {STEPS.map((s) => (
                <li key={s.key} className={u.steps[s.key] ? "done" : s.key === u.next ? "next" : ""}>
                  <span className="act-journey-dot">{u.steps[s.key] && <Svg d={I.check} size={12} />}</span>
                  <span>{s.label}</span>
                  <small>{u.steps[s.key] ? fmtDate(u.steps[s.key]!) : s.key === u.next ? "Stopped before this" : "Not yet"}</small>
                </li>
              ))}
            </ol>
          </div>
          {can(me, "activity", "create") && <NoteForm username={u.username} onSaved={load} onError={fail} />}
          {u.lastNote && (
            <div className="card act-last-note">
              <h3 className="act-h">Last support note</h3>
              <strong>{outcomeLabel(u.lastNote.outcome) || "Contacted"}</strong>
              <p>{u.lastNote.note}</p>
              <small className="muted">
                {u.lastNote.by} · {fmtDate(u.lastNote.at)}
              </small>
              <button type="button" className="link" onClick={() => setParams({ group: "support" })}>
                See all notes
              </button>
            </div>
          )}
        </aside>

        <div className="card act-timeline">
          <div className="act-tl-top">
            <h2>Timeline</h2>
            <span className="muted">{loading ? "Loading…" : data.total ? `${first}–${last} of ${data.total}` : "Nothing found"}</span>
          </div>

          <div className="chips act-groups" role="group" aria-label="Kind of activity">
            <button className={!group ? "chip on" : "chip"} onClick={() => setParams({ group: "" })} aria-pressed={!group}>
              All <span className="chip-count">{allCount}</span>
            </button>
            {GROUPS.filter((g) => data.groups[g.key] || group === g.key).map((g) => (
              <button key={g.key} className={group === g.key ? "chip on" : "chip"} onClick={() => setParams({ group: g.key })} aria-pressed={group === g.key}>
                <span className={`act-chip-dot g-${g.key}`} />
                {g.label} <span className="chip-count">{data.groups[g.key] ?? 0}</span>
              </button>
            ))}
          </div>

          <div className="toolbar act-tl-filters">
            <div className="sort">
              <span>Dates</span>
              <SearchSelect label="Dates" value={range} options={RANGES.map((r) => ({ value: r.key, label: r.label }))} onChange={(v) => setParams({ range: v, from: "", to: "" })} />
            </div>
            {range === "custom" && (
              <div className="act-dates">
                <input type="date" aria-label="From" value={from} max={to || undefined} onChange={(e) => setParams({ from: e.target.value })} />
                <span>to</span>
                <input type="date" aria-label="To" value={to} min={from || undefined} onChange={(e) => setParams({ to: e.target.value })} />
              </div>
            )}
            <div className="sort">
              <span>Channel</span>
              <SearchSelect
                label="Channel"
                allLabel="All channels"
                value={channel}
                options={[
                  { value: "app", label: "Mobile app" },
                  { value: "web", label: "Web panel" },
                  { value: "support", label: "Support" },
                ]}
                onChange={(v) => setParams({ channel: v })}
              />
            </div>
            <div className="sort">
              <span>Per page</span>
              <SearchSelect label="Per page" value={String(size)} options={["25", "50", "100"].map((n) => ({ value: n, label: n }))} onChange={(v) => setParams({ size: v === "50" ? "" : v })} />
            </div>
            {filtered && (
              <button type="button" className="link" onClick={() => setParams({ group: "", channel: "", range: "", from: "", to: "" })}>
                Clear filters
              </button>
            )}
          </div>

          {error && <p className="error">{error}</p>}
          <div className={loading ? "act-tl-list loading" : "act-tl-list"}>
            {!loading && data.events.length === 0 && (
              <p className="empty-row">
                {filtered ? "Nothing matches these filters." : "Nothing recorded yet. Activity is recorded from the latest update; the journey uses their existing data."}
              </p>
            )}
            {days.map((d) => (
              <div key={d.day} className="act-day">
                <div className="act-day-label">{d.day}</div>
                <ul className="act-tl">
                  {d.items.map((e) => (
                    <li key={e.id} className={`act-ev g-${e.kind === "note" ? "support" : groupOf(e.kind, e.name)}${e.kind === "note" ? " note" : ""}`}>
                      <span className="act-ev-dot" />
                      <span className="act-ev-time">{fmtTime(e.at)}</span>
                      <div className="act-ev-body">
                        {e.kind === "note" ? (
                          <>
                            <strong>
                              <Svg d={I.note} size={13} /> {String(e.detail?.by ?? "Support")} · {viaLabel(e.detail?.via)} · {outcomeLabel(e.detail?.outcome)}
                            </strong>
                            <p>{String(e.detail?.note ?? "")}</p>
                          </>
                        ) : (
                          <>
                            <span>{activityLabel(e.kind, e.name)}</span>
                            <small>
                              {e.channel === "web" ? "Web panel" : "App"}
                              {e.screen && e.kind !== "screen" ? ` · on ${screenLabel(e.screen)}` : ""}
                              {e.detail?.method ? ` · ${e.detail.method === "google" ? "Google" : "password"}` : ""}
                              {e.detail?.plan ? ` · ${String(e.detail.plan)}` : ""}
                              {e.appVersion ? ` · v${e.appVersion}` : ""}
                            </small>
                            {e.detail?.error ? <small className="act-crash-error">{String(e.detail.error)}</small> : null}
                          </>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {pages > 1 && <Pages page={data.page} count={pages} onPage={(p) => setParams({ page: p === 1 ? "" : String(p) })} />}
        </div>
      </div>
    </section>
  );
}

/** Support logs a call: how they reached the user, what happened, and a note. */
function NoteForm({ username, onSaved, onError }: { username: string; onSaved: () => void; onError: (e: unknown) => void }) {
  const [note, setNote] = useState("");
  const [outcome, setOutcome] = useState<string>("reached");
  const [via, setVia] = useState<string>("call");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function save() {
    if (!note.trim()) return setProblem("Write what happened.");
    setSaving(true);
    setProblem(null);
    try {
      await api("POST", `/admin/api/activity/${encodeURIComponent(username)}`, { note, outcome, via });
      setNote("");
      onSaved();
    } catch (e) {
      if (e instanceof Expired) onError(e);
      else setProblem((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card act-note-form">
      <h3 className="act-h">Add a support note</h3>
      <div className="act-note-row">
        <SearchSelect label="Contacted by" value={via} options={VIA.map((v) => ({ value: v.key, label: v.label }))} onChange={setVia} block />
        <SearchSelect label="Outcome" value={outcome} options={OUTCOMES.map((o) => ({ value: o.key, label: o.label }))} onChange={setOutcome} block />
      </div>
      <textarea rows={4} placeholder="What did they say? Why did they stop?" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
      {problem && <p className="error">{problem}</p>}
      <div className="act-note-foot">
        <button type="button" className="primary" onClick={save} disabled={saving || !note.trim()}>
          {saving ? "Saving…" : "Save note"}
        </button>
      </div>
    </div>
  );
}
