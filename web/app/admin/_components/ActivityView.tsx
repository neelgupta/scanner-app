"use client";

/**
 * User activity: where each app user is in their journey (signed up → scanned → saved → Google Sheet → followed up →
 * bought a plan), what they did last and how long ago, so support can call the ones who stopped. Filters by the step
 * they stopped at, last screen, channel, plan, sign-up date, inactivity and whether support has contacted them.
 * A user's row opens their activity page (/admin/activity/<username>): timeline, filters and support notes.
 */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type ActivityUser, INACTIVITY, type InactivityKey, STEPS, type StepKey, activityLabel, screenLabel } from "@/lib/activityNames";
import { ContactButtons, I, InactiveBadge, PLANS, StepMeter, Svg, ago, fmtDate, outcomeLabel, planLabel, stepIndex, stepLabel } from "./activityUi";
import { Expired, api, useAdmin } from "./client";
import { downloadCsv, csvTime } from "./csv";
import { Pages } from "./Pages";
import { SearchSelect } from "./SearchSelect";

const PAGE_SIZE = 25;
const DAY = 86_400_000;
/** The list's filters are kept while going to a user's page and back (this browser tab). */
const FILTERS_KEY = "nokard.activity.filters";

const SIGNED_UP = [
  { key: "7", label: "Last 7 days" },
  { key: "30", label: "Last 30 days" },
  { key: "90", label: "Last 90 days" },
] as const;
const SORTS = [
  { key: "inactive", label: "Longest inactive first" },
  { key: "recent", label: "Recently active first" },
  { key: "newest", label: "Newest sign-ups first" },
  { key: "furthest", label: "Least progress first" },
] as const;

function inactivityOf(u: ActivityUser): InactivityKey | null {
  if (u.daysInactive === null) return null;
  return INACTIVITY.find((b) => u.daysInactive! >= b.min && u.daysInactive! <= b.max)?.key ?? null;
}

export default function ActivityView() {
  const { onExpired } = useAdmin();
  const router = useRouter();
  const [users, setUsers] = useState<ActivityUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [inactive, setInactive] = useState<InactivityKey | "">("");
  const [stopped, setStopped] = useState<StepKey | "">("");
  const [screen, setScreen] = useState("");
  const [channel, setChannel] = useState("");
  const [plan, setPlan] = useState("");
  const [signedUp, setSignedUp] = useState("");
  const [contacted, setContacted] = useState("");
  const [crashedOnly, setCrashedOnly] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);
  const [sort, setSort] = useState<(typeof SORTS)[number]["key"]>("inactive");
  const [page, setPage] = useState(1);

  const fail = useCallback((e: unknown) => (e instanceof Expired ? onExpired(e.message) : setError((e as Error).message)), [onExpired]);
  const load = useCallback(
    () =>
      api<{ users: ActivityUser[] }>("GET", "/admin/api/activity")
        .then((r) => setUsers(r.users))
        .catch(fail),
    [fail],
  );
  useEffect(() => {
    load();
  }, [load]);

  const base = useMemo(() => (users ?? []).filter((u) => showRemoved || !u.removed), [users, showRemoved]);

  /** Everything but the inactivity filter (the chips count within the other filters). */
  const filteredBase = useMemo(() => {
    const q = search.trim().toLowerCase();
    const since = signedUp ? Date.now() - Number(signedUp) * DAY : 0;
    return base.filter(
      (u) =>
        (!q || [u.username, u.name, u.email, u.phone].some((v) => v?.toLowerCase().includes(q))) &&
        (!stopped || u.furthest === stopped) &&
        (!screen || u.lastScreen === screen) &&
        (!channel || (channel === "both" ? u.channels.length > 1 : u.channels.includes(channel))) &&
        (!plan || u.plan === plan) &&
        (!since || Date.parse(u.created) >= since) &&
        (!contacted || (contacted === "yes" ? !!u.lastNote : !u.lastNote)) &&
        (!crashedOnly || u.crashes > 0),
    );
  }, [base, search, stopped, screen, channel, plan, signedUp, contacted, crashedOnly]);

  const filtered = useMemo(() => {
    const list = filteredBase.filter((u) => !inactive || inactivityOf(u) === inactive);
    const t = (s: string | null) => (s ? Date.parse(s) : 0);
    return [...list].sort((a, b) =>
      sort === "recent"
        ? t(b.lastActive) - t(a.lastActive)
        : sort === "newest"
          ? t(b.created) - t(a.created)
          : sort === "furthest"
            ? stepIndex(a.furthest) - stepIndex(b.furthest) || t(a.lastActive) - t(b.lastActive)
            : (b.daysInactive ?? 1e9) - (a.daysInactive ?? 1e9),
    );
  }, [filteredBase, inactive, sort]);

  // Filters back from this tab's last visit (after opening a user and coming back).
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    try {
      const f = JSON.parse(sessionStorage.getItem(FILTERS_KEY) ?? "{}");
      if (f.search) setSearch(f.search);
      if (f.inactive) setInactive(f.inactive);
      if (f.stopped) setStopped(f.stopped);
      if (f.screen) setScreen(f.screen);
      if (f.channel) setChannel(f.channel);
      if (f.plan) setPlan(f.plan);
      if (f.signedUp) setSignedUp(f.signedUp);
      if (f.contacted) setContacted(f.contacted);
      if (f.showRemoved) setShowRemoved(true);
      if (f.sort) setSort(f.sort);
      if (f.page) setTimeout(() => setPage(f.page), 0);
    } catch {}
    setRestored(true);
  }, []);
  useEffect(() => {
    if (!restored) return;
    try {
      sessionStorage.setItem(FILTERS_KEY, JSON.stringify({ search, inactive, stopped, screen, channel, plan, signedUp, contacted, showRemoved, sort, page }));
    } catch {}
  }, [restored, search, inactive, stopped, screen, channel, plan, signedUp, contacted, showRemoved, sort, page]);

  useEffect(() => {
    if (restored) setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, inactive, stopped, screen, channel, plan, signedUp, contacted, showRemoved, sort]);

  const screens = useMemo(() => {
    const seen = new Set(base.map((u) => u.lastScreen).filter(Boolean) as string[]);
    return [...seen].map((s) => ({ value: s, label: screenLabel(s) })).sort((a, b) => a.label.localeCompare(b.label));
  }, [base]);

  const funnel = useMemo(
    () =>
      STEPS.map((s) => ({
        ...s,
        reached: base.filter((u) => u.steps[s.key]).length,
        stoppedHere: base.filter((u) => u.furthest === s.key).length,
      })),
    [base],
  );

  if (!users) return <p className="muted">{error ?? "Loading…"}</p>;

  const total = base.length || 1;
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const shown = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const anyFilter = !!(search || inactive || stopped || screen || channel || plan || signedUp || contacted);
  const clear = () => {
    setSearch("");
    setInactive("");
    setStopped("");
    setScreen("");
    setChannel("");
    setPlan("");
    setSignedUp("");
    setContacted("");
  };

  function exportCsv() {
    downloadCsv(`user-activity-${new Date().toISOString().slice(0, 10)}.csv`, [
      ["Username", "Name", "Email", "Phone", "Signed up", "Sign-up method", "Stopped at", "Next step", "Scans", "Contacts", "Plan", "Last active", "Days inactive", "Last activity", "Last screen", "Channels", "App version", "App crashes", "Last support note", "Note by", "Note date"],
      ...filtered.map((u) => [
        u.username,
        u.name,
        u.email,
        u.phone,
        csvTime(u.created),
        u.signupMethod === "google" ? "Google" : "Email & password",
        stepLabel(u.furthest),
        u.next ? stepLabel(u.next) : "All done",
        u.scans,
        u.contacts,
        planLabel(u),
        csvTime(u.lastActive),
        u.daysInactive,
        u.last ? activityLabel(u.last.kind, u.last.name) : "",
        screenLabel(u.lastScreen),
        u.channels.join(" + "),
        u.appVersion,
        u.crashes,
        u.lastNote?.note,
        u.lastNote?.by,
        csvTime(u.lastNote?.at),
      ]),
    ]);
  }

  return (
    <section className="act">
      <div className="head">
        <div>
          <h1>User activity</h1>
          <p className="muted">Where each user stopped and how long they&apos;ve been away, so support can reach out.</p>
        </div>
        <button type="button" className="btn-icon" onClick={exportCsv} disabled={!filtered.length}>
          <Svg d={I.download} /> Export CSV
        </button>
      </div>
      {error && <p className="error">{error}</p>}

      {/* The journey: how many users reached each step, and how many stopped there (click to list them). */}
      <div className="card act-funnel">
        <div className="act-funnel-head">
          <h2>Journey</h2>
          <span className="muted">{base.length} users · click a step to see who stopped there</span>
        </div>
        <div className="act-steps">
          {funnel.map((s, i) => (
            <button
              key={s.key}
              type="button"
              className={stopped === s.key ? "act-step on" : "act-step"}
              onClick={() => setStopped(stopped === s.key ? "" : s.key)}
              aria-pressed={stopped === s.key}
            >
              <span className="act-step-n">{i + 1}</span>
              <span className="act-step-label">{s.label}</span>
              <span className="act-step-count">
                {s.reached}
                <small>{Math.round((s.reached / total) * 100)}%</small>
              </span>
              <span className="act-bar">
                <span style={{ width: `${(s.reached / total) * 100}%` }} />
              </span>
              <span className="act-step-stop">
                {i === STEPS.length - 1 ? `${s.stoppedHere} completed` : `${s.stoppedHere} stopped here`}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="chips" role="group" aria-label="Last active">
        <button className={!inactive ? "chip on" : "chip"} onClick={() => setInactive("")} aria-pressed={!inactive}>
          All <span className="chip-count">{filteredBase.length}</span>
        </button>
        {INACTIVITY.map((b) => (
          <button key={b.key} className={inactive === b.key ? "chip on" : "chip"} onClick={() => setInactive(b.key)} aria-pressed={inactive === b.key}>
            {b.key === "today" ? b.label : `Inactive ${b.label}`}{" "}
            <span className="chip-count">{filteredBase.filter((u) => inactivityOf(u) === b.key).length}</span>
          </button>
        ))}
      </div>

      <div className="chips" role="group" aria-label="Crashes">
        <button className={crashedOnly ? "chip on" : "chip"} onClick={() => setCrashedOnly(!crashedOnly)} aria-pressed={crashedOnly}>
          App crashed
          <span className="chip-count">{filteredBase.filter((u) => u.crashes > 0).length}</span>
        </button>
      </div>

      <div className="toolbar act-toolbar">
        <label className="search">
          <span className="sr-only">Search users</span>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path
              fill="currentColor"
              d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"
            />
          </svg>
          <input
            type="search"
            placeholder="Search name, username, email or phone"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setSearch("")}
          />
        </label>
        <Filter label="Stopped at">
          <SearchSelect label="Stopped at" allLabel="Any step" value={stopped} options={STEPS.map((s) => ({ value: s.key, label: s.label }))} onChange={(v) => setStopped(v as StepKey | "")} />
        </Filter>
        <Filter label="Last screen">
          <SearchSelect label="Last screen" allLabel="Any screen" placeholder="Search screens…" value={screen} options={screens} onChange={setScreen} />
        </Filter>
        <Filter label="Channel">
          <SearchSelect
            label="Channel"
            allLabel="App or web"
            value={channel}
            options={[
              { value: "app", label: "Mobile app" },
              { value: "web", label: "Web panel" },
              { value: "both", label: "Both" },
            ]}
            onChange={setChannel}
          />
        </Filter>
        <Filter label="Plan">
          <SearchSelect label="Plan" allLabel="Any plan" value={plan} options={PLANS.map((p) => ({ value: p.key, label: p.label }))} onChange={setPlan} />
        </Filter>
        <Filter label="Signed up">
          <SearchSelect label="Signed up" allLabel="Any time" value={signedUp} options={SIGNED_UP.map((p) => ({ value: p.key, label: p.label }))} onChange={setSignedUp} />
        </Filter>
        <Filter label="Support">
          <SearchSelect
            label="Support"
            allLabel="Anyone"
            value={contacted}
            options={[
              { value: "no", label: "Not contacted yet" },
              { value: "yes", label: "Contacted" },
            ]}
            onChange={setContacted}
          />
        </Filter>
        <Filter label="Sort">
          <SearchSelect label="Sort" value={sort} options={SORTS.map((s) => ({ value: s.key, label: s.label }))} onChange={(v) => setSort(v as typeof sort)} />
        </Filter>
      </div>

      <div className="card list">
        <p className="result-line act-result">
          Showing {filtered.length} of {base.length}
          {anyFilter && (
            <button className="link" onClick={clear}>
              Clear filters
            </button>
          )}
          <label className="act-removed">
            <input type="checkbox" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} /> Include removed and deleted accounts
          </label>
        </p>
        <div className="table-scroll">
          <table className="act-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Stopped at</th>
                <th>Last activity</th>
                <th>Inactive</th>
                <th>Plan</th>
                <th>Support</th>
                <th>Contact</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr>
                  <td colSpan={7} className="empty-row">
                    No users match.{" "}
                    {anyFilter && (
                      <button className="link" onClick={clear}>
                        Clear filters
                      </button>
                    )}
                  </td>
                </tr>
              )}
              {shown.map((u) => (
                <tr key={u.username} className="act-row" onClick={() => router.push(`/admin/activity/${encodeURIComponent(u.username)}`)}>
                  <td>
                    <div className="act-user">
                      <strong>{u.name || u.username}</strong>
                      {u.crashes > 0 && <span className="badge off">{u.crashes === 1 ? "CRASHED" : `CRASHED ×${u.crashes}`}</span>}
                      <span>
                        {u.username} · joined {fmtDate(u.created)}
                        {u.signupMethod === "google" ? " via Google" : ""}
                      </span>
                      {u.removed && <span className="badge off">{u.removed === "self" ? "DELETED BY USER" : "REMOVED"}</span>}
                    </div>
                  </td>
                  <td>
                    <StepMeter u={u} />
                  </td>
                  <td>
                    {u.last ? (
                      <div className="act-last">
                        <span>{activityLabel(u.last.kind, u.last.name)}</span>
                        <small>
                          {u.last.channel === "web" ? "Web panel" : "App"}
                          {u.lastScreen && u.last.kind !== "screen" ? ` · on ${screenLabel(u.lastScreen)}` : ""}
                        </small>
                      </div>
                    ) : (
                      <span className="muted-cell">No activity recorded yet</span>
                    )}
                  </td>
                  <td>
                    <InactiveBadge u={u} />
                  </td>
                  <td>
                    <span className={`act-plan ${u.plan}`}>{planLabel(u)}</span>
                    <small className="act-sub">
                      {u.scans} scans · {u.contacts} contacts
                    </small>
                  </td>
                  <td>
                    {u.lastNote ? (
                      <div className="act-last">
                        <span>{outcomeLabel(u.lastNote.outcome) || "Contacted"}</span>
                        <small>
                          {ago(u.lastNote.at)} · {u.lastNote.by}
                        </small>
                      </div>
                    ) : (
                      <span className="muted-cell">Not contacted</span>
                    )}
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <ContactButtons u={u} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {pages > 1 && <Pages page={page} count={pages} onPage={setPage} />}
      </div>

    </section>
  );
}

function Filter({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="sort">
      <span>{label}</span>
      {children}
    </div>
  );
}
