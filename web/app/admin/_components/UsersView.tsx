"use client";

/**
 * Users page: add, reset password, rename and remove app users; see their plan and give or end one; give them a role
 * (what they can do in this panel). Each action shows only if the signed-in person's role allows it.
 */
import { ICON, Svg } from "./emailClient";
import { SearchSelect } from "./SearchSelect";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { type AdminPlan, type PlanStatus, type User, Expired, api, can, fmtDate, rupees, timeAgo, useAdmin } from "./client";
import { Dialog, type DialogSpec } from "./Dialog";
import { Drawer } from "./Drawer";
import { NotifyDrawer } from "./NotifyDrawer";
import { Pages } from "./Pages";
import { type MenuItem, RowMenu } from "./RowMenu";

type Credentials = { title: string; username: string; password: string };
type RoleOption = { id: string; name: string; isDefault: boolean };

const FILTERS = [
  { key: "all", label: "All" },
  { key: "active", label: "Active (7 days)" },
  { key: "inactive", label: "Inactive" },
  { key: "never", label: "Never logged in" },
  { key: "paid", label: "On a plan" },
  { key: "free", label: "Free scans" },
  { key: "noscans", label: "Out of scans" },
  { key: "overlimit", label: "Over fair use" },
  { key: "top", label: "Top usage (30 days)" },
  { key: "low", label: "Lowest usage (30 days)" },
  { key: "removed", label: "Removed" },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

const SORTS = [
  { key: "name", label: "Name (A–Z)" },
  { key: "recent", label: "Last active" },
  { key: "newest", label: "Newest first" },
  { key: "most", label: "Most scans (30 days)" },
  { key: "least", label: "Fewest scans (30 days)" },
] as const;
type SortKey = (typeof SORTS)[number]["key"];

const WEEK_MS = 7 * 86400_000;

/** Which activity group an app user is in (admins aren't app users, so they only show under "All"). */
function activity(u: User, now: number): FilterKey | null {
  if (u.admin) return null;
  if (!u.lastSeen) return "never";
  return now - new Date(u.lastSeen).getTime() <= WEEK_MS ? "active" : "inactive";
}

/** Which plan group an app user is in. */
function planGroup(u: User): FilterKey | null {
  if (u.admin || !u.plan) return null;
  return u.plan.state === "active" ? "paid" : u.plan.state === "free" ? "free" : "noscans";
}

/** Removed users only show under "Removed"; every other filter is about current users. */
const inFilter = (u: User, f: FilterKey, now: number, usage: { top: Set<string>; low: Set<string> }) =>
  f === "removed"
    ? !!u.removedAt
    : !u.removedAt &&
      (f === "all" ||
        activity(u, now) === f ||
        planGroup(u) === f ||
        (f === "overlimit" && !!u.plan?.limitReached) ||
        (f === "top" && usage.top.has(u.username)) ||
        (f === "low" && usage.low.has(u.username)));

/** The busiest and the quietest fifth of app users by scans in the last 30 days (the busiest need at least one scan). */
function usageGroups(users: User[]) {
  const list = users.filter((u) => !u.admin && !u.removedAt).sort((a, b) => (b.scans30 ?? 0) - (a.scans30 ?? 0));
  const n = Math.max(1, Math.ceil(list.length / 5));
  return {
    top: new Set(list.slice(0, n).filter((u) => (u.scans30 ?? 0) > 0).map((u) => u.username)),
    low: new Set(list.slice(-n).map((u) => u.username)),
  };
}

/** Users per page. */
const PAGE = 25;

export default function UsersView() {
  const { me, onExpired } = useAdmin();
  const [users, setUsers] = useState<User[] | null>(null);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [creds, setCreds] = useState<Credentials | null>(null);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  /** Users ticked for a notification (kept while paging and filtering). */
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notifying, setNotifying] = useState(false);

  /** Runs an action; shows its error, or sends you to the login when the session ended. */
  const act = useCallback(
    async (fn: () => Promise<void>) => {
      setError(null);
      try {
        await fn();
      } catch (e) {
        if (e instanceof Expired) onExpired(e.message);
        else setError((e as Error).message);
      }
    },
    [onExpired],
  );

  // Admin accounts aren't app users, so they're not listed (they're managed with `npm run seed`).
  const load = useCallback(
    () =>
      act(async () => {
        const r = await api<{ users: User[]; roles: RoleOption[] }>("GET", "/admin/api/users");
        setUsers(r.users.filter((u) => !u.admin));
        setRoles(r.roles);
      }),
    [act],
  );

  useEffect(() => {
    load();
  }, [load]);

  // Search, filter and sort live in the address (?q=&filter=&sort=), so a view can be bookmarked or refreshed.
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const filter = (FILTERS.some((f) => f.key === params.get("filter")) ? params.get("filter") : "all") as FilterKey;
  const sort = (SORTS.some((x) => x.key === params.get("sort")) ? params.get("sort") : "name") as SortKey;
  const pageParam = Math.max(Math.floor(Number(params.get("page"))) || 1, 1);
  const roleFilter = params.get("role") ?? "";
  /** A user's role: the one picked for them, or the default role. */
  const roleOf = useCallback(
    (u: User) => roles.find((r) => r.id === u.roleId) ?? roles.find((r) => r.isDefault),
    [roles],
  );
  const [search, setSearch] = useState(q);
  useEffect(() => setSearch(q), [q]);

  /** Search, filter and sort live in the address, so a view can be bookmarked. Changing one goes back to page 1. */
  const setParams = useCallback(
    (changes: Record<string, string>) => {
      const next = new URLSearchParams(params.toString());
      if (!("page" in changes)) next.delete("page");
      for (const [k, v] of Object.entries(changes)) {
        if (!v || (k === "filter" && v === "all") || (k === "sort" && v === "name") || (k === "page" && v === "1")) next.delete(k);
        else next.set(k, v);
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  // Typing updates the list at once; the address follows shortly after.
  useEffect(() => {
    if (search === q) return;
    const t = setTimeout(() => setParams({ q: search.trim() }), 250);
    return () => clearTimeout(t);
  }, [search, q, setParams]);

  const now = Date.now();
  const usage = useMemo(() => usageGroups(users ?? []), [users]);
  const counts = useMemo(() => {
    const c: Record<FilterKey, number> = { all: 0, active: 0, inactive: 0, never: 0, paid: 0, free: 0, noscans: 0, overlimit: 0, top: 0, low: 0, removed: 0 };
    for (const u of users ?? []) {
      if (u.removedAt) {
        c.removed++;
        continue;
      }
      c.all++;
      const a = activity(u, now);
      if (a) c[a]++;
      const p = planGroup(u);
      if (p) c[p]++;
      if (u.plan?.limitReached) c.overlimit++;
      if (usage.top.has(u.username)) c.top++;
      if (usage.low.has(u.username)) c.low++;
    }
    return c;
  }, [users, now, usage]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const list = (users ?? []).filter(
      (u) =>
        inFilter(u, filter, now, usage) &&
        (!roleFilter || roleOf(u)?.id === roleFilter) &&
        (!needle ||
          u.username.toLowerCase().includes(needle) ||
          (u.name ?? "").toLowerCase().includes(needle) ||
          (u.phone ?? "").includes(needle)),
    );
    return list.sort((a, b) =>
      sort === "recent"
        ? (b.lastSeen ?? "").localeCompare(a.lastSeen ?? "")
        : sort === "newest"
          ? b.created.localeCompare(a.created)
          : sort === "most"
            ? (b.scans30 ?? 0) - (a.scans30 ?? 0) || (b.scans ?? 0) - (a.scans ?? 0)
            : sort === "least"
              ? (a.scans30 ?? 0) - (b.scans30 ?? 0) || (a.scans ?? 0) - (b.scans ?? 0)
              : (a.name || a.username).localeCompare(b.name || b.username),
    );
  }, [users, search, filter, sort, now, roleFilter, roleOf, usage]);
  const pages = Math.max(Math.ceil(visible.length / PAGE), 1);
  const page = Math.min(pageParam, pages);
  const shown = visible.slice((page - 1) * PAGE, page * PAGE);

  const selectable = visible.filter((u) => !u.removedAt && !u.admin);
  const pageSelectable = shown.filter((u) => !u.removedAt && !u.admin);
  const allOnPage = pageSelectable.length > 0 && pageSelectable.every((u) => selected.has(u.username));
  const toggle = (names: string[], on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      for (const x of names) on ? n.add(x) : n.delete(x);
      return n;
    });
  const canNotify = can(me, "users", "edit");

  const filtered = search.trim() !== "" || filter !== "all" || !!roleFilter;
  const clearFilters = () => {
    setSearch("");
    setParams({ q: "", filter: "all", role: "" });
  };

  const path = (u: User) => `/admin/api/users/${encodeURIComponent(u.username)}`;

  const resetPassword = (u: User) =>
    setDialog({
      title: `Reset password for ${u.username}?`,
      message: "They'll be signed out of the app on every phone and need the new password to log in again.",
      confirmLabel: "Reset password",
      input: { label: "New password", placeholder: "Leave empty to generate one", type: "password-optional" },
      onConfirm: async (custom) => {
        if (custom && custom.length < 8) return "A password must be at least 8 characters.";
        await act(async () => {
          const r = await api<{ username: string; password: string }>("POST", `${path(u)}/reset-password`, custom ? { password: custom } : {});
          // Your own reset signs this page out too; the next action asks you to log in with the new password.
          setCreds({ title: `New password for ${r.username}`, username: r.username, password: r.password });
        });
      },
    });
  const edit = (u: User) => (setAdding(false), setEditing(u));
  const remove = (u: User) =>
    setDialog({
      title: `Remove ${u.username}?`,
      message:
        "They're signed out of the app immediately and can't log in. Their usage, AI calls, plan and payments are kept (so totals stay right), and you can restore them from the Removed filter. Their username stays reserved.",
      confirmLabel: "Remove user",
      danger: true,
      onConfirm: async () => {
        await act(async () => {
          await api("DELETE", path(u));
          await load();
        });
      },
    });

  const restore = (u: User) =>
    setDialog({
      title: `Restore ${u.username}?`,
      message: "They can log in again with their old password, and keep all their history.",
      confirmLabel: "Restore user",
      onConfirm: async () => {
        await act(async () => {
          await api("POST", path(u));
          await load();
        });
      },
    });

  const givePlan = async (u: User) => {
    let plans: AdminPlan[] = [];
    await act(async () => {
      plans = (await api<{ plans: AdminPlan[] }>("GET", "/admin/api/billing")).plans;
    });
    if (!plans.length) return setError("Add a plan on the Plans page first.");
    const running = u.plan?.state === "active";
    setDialog({
      title: `Give ${u.username} a plan`,
      message: running
        ? "They already have a plan. The new one is added on top: its days start when the current one ends, and its scans are added."
        : "It starts now, without online payment (for example, if they paid by bank transfer). It isn't listed under Payments.",
      confirmLabel: "Give plan",
      select: {
        label: "Plan",
        options: plans.map((p) => ({
          value: p.id,
          label: `${p.name}: ${rupees(p.total)} incl. GST, ${p.durationDays} days${p.active ? "" : " (hidden)"}`,
        })),
      },
      onConfirm: async (planId) => {
        await act(async () => {
          await api("POST", `${path(u)}/plan`, { planId });
          await load();
        });
      },
    });
  };
  const changeRole = (u: User) => {
    const current = roleOf(u);
    // The dialog starts on its first choice: put the user's current role first.
    const options = [...roles].sort((x, y) => Number(y.id === current?.id) - Number(x.id === current?.id));
    setDialog({
      title: `Change ${u.username}'s role`,
      message: "The role decides which pages they can open in this panel, what they can change there, and whether they see only their own data or everyone's. It takes effect right away.",
      confirmLabel: "Save role",
      select: { label: "Role", options: options.map((r) => ({ value: r.id, label: r.isDefault ? `${r.name} (default)` : r.name })) },
      onConfirm: async (roleId) => {
        await act(async () => {
          await api("PUT", `${path(u)}/role`, { roleId });
          await load();
        });
      },
    });
  };

  const setUnlimited = (u: User, unlimited: boolean) =>
    setDialog({
      title: unlimited ? `Make ${u.username} an unlimited account?` : `Make ${u.username} a normal account?`,
      message: unlimited
        ? "They can scan without limits, and the app shows them nothing about plans, scan limits or payments (the Terms and Privacy Policy too). Any plan or free scans they have are kept for if you change this back."
        : "They go back to their free scans or plan, as before, and see plans and payments in the app again.",
      confirmLabel: unlimited ? "Make unlimited" : "Make normal",
      onConfirm: async () => {
        await act(async () => {
          await api("PATCH", `${path(u)}/plan`, { unlimited });
          await load();
        });
      },
    });

  const endPlan = (u: User) =>
    setDialog({
      title: `End ${u.username}'s plan?`,
      message: "Their plan stops now and they can't scan until they buy one again (unless they have free scans left). This doesn't refund a payment; do that in Razorpay.",
      confirmLabel: "End plan",
      danger: true,
      onConfirm: async () => {
        await act(async () => {
          await api("DELETE", `${path(u)}/plan`);
          await load();
        });
      },
    });

  return (
    <section>
      <div className="head">
        <div>
          <h1>Users</h1>
          <p className="muted">
            {users ? `${counts.all} app ${counts.all === 1 ? "user" : "users"}${counts.removed ? ` · ${counts.removed} removed` : ""}` : "Loading…"}
          </p>
        </div>
        {can(me, "users", "create") && (
          <button className="primary btn-icon" onClick={() => (setEditing(null), setAdding(true))}>
            <Svg d={ICON.plus} /> Add user
          </button>
        )}
      </div>

      {creds && <CredentialsBox creds={creds} onDone={() => setCreds(null)} />}

      {editing && (
        <Drawer title={`Edit ${editing.username}`} onClose={() => setEditing(null)}>
          <UserForm
            key={editing.username}
            user={editing}
            onCancel={() => setEditing(null)}
            onSaved={async () => {
              setEditing(null);
              await load();
            }}
            onExpired={onExpired}
          />
        </Drawer>
      )}

      {adding && (
        <Drawer title="New user" onClose={() => setAdding(false)}>
          <UserForm
            onCancel={() => setAdding(false)}
            onSaved={async (c) => {
              setAdding(false);
              if (c) setCreds(c);
              await load();
            }}
            onExpired={onExpired}
          />
        </Drawer>
      )}

      {notifying && (
        <Drawer title="Send a notification" onClose={() => setNotifying(false)}>
          <NotifyDrawer usernames={[...selected]} onClose={() => setNotifying(false)} onExpired={onExpired} />
        </Drawer>
      )}

      {error && <p className="error">{error}</p>}

      <div className="toolbar">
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
            placeholder="Search by username, name or phone"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setSearch("")}
          />
        </label>
        <div className="sort">
          <span>Role</span>
          <SearchSelect
            label="Role"
            allLabel="All roles"
            placeholder="Search roles…"
            value={roleFilter}
            options={roles.map((r) => ({ value: r.id, label: r.name }))}
            onChange={(v) => setParams({ role: v })}
          />
        </div>
        <div className="sort">
          <span>Sort</span>
          <SearchSelect
            label="Sort"
            placeholder="Search sort orders…"
            value={sort}
            options={SORTS.map((x) => ({ value: x.key, label: x.label }))}
            onChange={(v) => setParams({ sort: v })}
          />
        </div>
      </div>
      <div className="chips" role="group" aria-label="Filter users">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            className={filter === f.key ? "chip on" : "chip"}
            aria-pressed={filter === f.key}
            onClick={() => setParams({ filter: f.key })}
          >
            {f.label} <span className="chip-count">{counts[f.key]}</span>
          </button>
        ))}
      </div>

      <div className="card list">
        {users && filtered && (
          <p className="result-line">
            Showing {visible.length} of {filter === "removed" ? counts.removed : counts.all}
            <button className="link" onClick={clearFilters}>
              Clear
            </button>
          </p>
        )}
        {canNotify && (
          <div className="result-line" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            {selected.size > 0 ? (
              <>
                <strong>{selected.size} selected</strong>
                {selected.size < selectable.length && (
                  <button className="link" onClick={() => toggle(selectable.map((u) => u.username), true)}>
                    Select all {selectable.length} shown
                  </button>
                )}
                <button className="link" onClick={() => setSelected(new Set())}>
                  Clear selection
                </button>
                <button className="primary" onClick={() => setNotifying(true)}>
                  Send notification
                </button>
              </>
            ) : (
              <span className="muted">Tick users (or use a filter like Top usage, then select all) to send them a notification.</span>
            )}
          </div>
        )}
        <table className="users">
          <thead>
            <tr>
              {canNotify && (
                <th style={{ width: 32 }}>
                  <input
                    type="checkbox"
                    aria-label="Select all on this page"
                    checked={allOnPage}
                    onChange={(e) => toggle(pageSelectable.map((u) => u.username), e.target.checked)}
                  />
                </th>
              )}
              <th>User</th>
              <th>Role</th>
              <th>Plan</th>
              <th>Last active</th>
              <th>Scans (30 days)</th>
              <th>Created</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users && visible.length === 0 && (
              <tr>
                <td colSpan={8} className="empty-row">
                  No users match.{" "}
                  <button className="link" onClick={clearFilters}>
                    Clear search and filters
                  </button>
                </td>
              </tr>
            )}
            {shown.map((u) => {
              const isMe = u.username === me.username;
              // Only admins may change admins.
              const canEdit = can(me, "users", "edit") && (me.admin || !u.admin);
              return (
                <tr key={u.username}>
                  {canNotify && (
                    <td>
                      {!u.removedAt && !u.admin && (
                        <input
                          type="checkbox"
                          aria-label={`Select ${u.username}`}
                          checked={selected.has(u.username)}
                          onChange={(e) => toggle([u.username], e.target.checked)}
                        />
                      )}
                    </td>
                  )}
                  <td>
                    <div className="user-cell">
                      <Avatar user={u} />
                      <div>
                        <div>
                          <Link href={`/admin/users/${encodeURIComponent(u.username)}`} className="user-name-link">
                            <strong>{u.username}</strong>
                          </Link>
                          {isMe && <span className="you">(you)</span>}
                        </div>
                        {u.name && <div className="name">{u.name}</div>}
                        {(u.email || u.phone) && <div className="name">{[u.email, u.phone].filter(Boolean).join(" · ")}</div>}
                      </div>
                    </div>
                  </td>
                  <td>
                    {u.removedAt ? (
                      <span
                        className="badge off"
                        title={`${u.deletedByUser ? "Deleted by the user" : "Removed"} ${new Date(u.removedAt).toLocaleString()}`}
                      >
                        {u.deletedByUser ? "DELETED BY USER" : "REMOVED"}
                      </span>
                    ) : (
                      <span className={u.admin ? "badge admin" : roleOf(u)?.isDefault === false ? "badge staff" : "badge"}>
                        {u.admin ? "ADMIN" : (roleOf(u)?.name ?? "User").toUpperCase()}
                      </span>
                    )}
                  </td>
                  <td>{u.plan ? <PlanCell plan={u.plan} /> : "—"}</td>
                  <td>{u.admin ? "—" : timeAgo(u.lastSeen ?? null)}</td>
                  <td>{u.admin ? "—" : `${(u.scans30 ?? 0).toLocaleString("en-IN")} (${(u.scans ?? 0).toLocaleString("en-IN")} in all)`}</td>
                  <td>{fmtDate(u.created)}</td>
                  <td className="menu-cell">
                    <RowMenu
                      label={`Actions for ${u.username}`}
                      items={u.removedAt ? [
                        { label: "View details", onSelect: () => router.push(`/admin/users/${encodeURIComponent(u.username)}`) },
                        ...(can(me, "users", "delete") && !u.deletedByUser ? [{ label: "Restore user", onSelect: () => restore(u) }] : []),
                      ] : [
                        { label: "View details", onSelect: () => router.push(`/admin/users/${encodeURIComponent(u.username)}`) },
                        ...(can(me, "plans", "edit") && !u.admin && !u.plan?.unlimited ? [{ label: "Give plan", onSelect: () => givePlan(u) }] : []),
                        ...(can(me, "plans", "edit") && !u.admin
                          ? [
                              u.plan?.unlimited
                                ? { label: "Make normal account", onSelect: () => setUnlimited(u, false) }
                                : { label: "Make unlimited account", onSelect: () => setUnlimited(u, true) },
                            ]
                          : []),
                        ...(can(me, "plans", "edit") && !u.plan?.unlimited && u.plan?.planName && u.plan.expiresAt && Date.parse(u.plan.expiresAt) > now
                          ? [{ label: "End plan", onSelect: () => endPlan(u) }]
                          : []),
                        ...(canEdit ? [{ label: "Reset password", onSelect: () => resetPassword(u) }] : []),
                        ...(canEdit ? [{ label: "Edit details", onSelect: () => edit(u) }] : []),
                        ...(can(me, "roles", "edit") && !u.admin ? [{ label: "Change role", onSelect: () => changeRole(u) }] : []),
                        ...(can(me, "users", "delete") && !isMe && !u.admin ? [{ label: "Remove user", onSelect: () => remove(u), danger: true }] : []),
                      ] satisfies MenuItem[]}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {pages > 1 && (
          <div className="pager">
            <span className="muted">
              {(page - 1) * PAGE + 1}–{Math.min(page * PAGE, visible.length)} of {visible.length} users
            </span>
            <Pages page={page} count={pages} onPage={(pg) => setParams({ page: String(pg) })} />
          </div>
        )}
      </div>
      <p className="muted small">Removing a user or resetting their password signs them out of the app immediately.</p>
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </section>
  );
}

/**
 * "Single · 234 of 2,000 used · till 2 Dec 2027" (flagged once past the fair-use limit), "Free · 3 of 10 left",
 * or why they can't scan.
 */
function PlanCell({ plan }: { plan: PlanStatus }) {
  const left = plan.scansLeft;
  const n = (x: number) => x.toLocaleString("en-IN");
  if (plan.unlimited)
    return (
      <div className="plan-cell">
        <strong>Unlimited account</strong>
        <div className="sub">No plans or limits · sees nothing about payments</div>
      </div>
    );
  if (plan.state === "active") {
    const limit = plan.scanLimit;
    const pct = limit ? Math.min(100, Math.round((plan.scansUsed / limit) * 100)) : 0;
    return (
      <div className="plan-cell">
        <strong>{plan.planName}</strong>
        {plan.limitReached && (
          <span className="badge warn" title="Past the plan's fair-use scan limit. They can still scan.">
            OVER FAIR USE
          </span>
        )}
        <div className="sub">
          {limit === null ? `${n(plan.scansUsed)} scans · no limit` : `${n(plan.scansUsed)} of ${n(limit)} used`} · till {fmtDate(plan.expiresAt!)}
        </div>
        {limit !== null && (
          <div className={plan.limitReached ? "meter low" : "meter"}>
            <span style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
    );
  }
  const pct = left === null || !plan.scanLimit ? 100 : Math.round((left / plan.scanLimit) * 100);
  const meter =
    left !== null && plan.scanLimit ? (
      <div className={pct <= 10 ? "meter low" : "meter"}>
        <span style={{ width: `${pct}%` }} />
      </div>
    ) : null;
  if (plan.state === "free")
    return (
      <div className="plan-cell">
        <strong>Free</strong>
        <div className="sub">
          {left} of {plan.freeScans} left
        </div>
        {meter}
      </div>
    );
  return (
    <div className="plan-cell none">
      <strong>{plan.reason === "expired" ? "Plan ended" : "Free scans used"}</strong>
      <div className="sub">{plan.reason === "expired" ? `on ${fmtDate(plan.expiresAt!)}` : "Needs a plan to scan"}</div>
    </div>
  );
}

function CredentialsBox({ creds, onDone }: { creds: Credentials; onDone: () => void }) {
  const [copied, setCopied] = useState<string>("Copy");
  async function copy() {
    try {
      await navigator.clipboard.writeText(`NoKard login\nUsername: ${creds.username}\nPassword: ${creds.password}`);
      setCopied("Copied");
      setTimeout(() => setCopied("Copy"), 1500);
    } catch {
      setCopied("Select and copy");
    }
  }
  return (
    <div className="card creds">
      <div>
        <strong>{creds.title}</strong>
        <p className="muted">Give these to the user. The password is shown only now.</p>
        <div className="credrow">
          <span>Username</span>
          <code>{creds.username}</code>
        </div>
        <div className="credrow">
          <span>Password</span>
          <code>{creds.password}</code>
        </div>
      </div>
      <div className="credbtns">
        <button onClick={copy}>{copied}</button>
        <button className="link" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}

/** Round photo, or the initials on a colour picked from the name. */
export function Avatar({ user, size = 40 }: { user: Pick<User, "username" | "name" | "photoUrl">; size?: number }) {
  const label = (user.name || user.username).trim();
  const initials = label
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  const hues = [217, 142, 25, 271, 330, 173, 45, 239];
  const hue = hues[[...label].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % hues.length];
  return user.photoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="avatar" src={user.photoUrl} alt="" width={size} height={size} />
  ) : (
    <span
      className="avatar initials"
      style={{ width: size, height: size, background: `hsl(${hue} 90% 93%)`, color: `hsl(${hue} 70% 35%)`, fontSize: size * 0.36 }}
    >
      {initials || "?"}
    </span>
  );
}

/** A picked image file → a JPEG data URL at most 512 px across (the server makes the final 256 × 256). */
async function shrinkPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file (JPG or PNG).");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => fail(new Error("That file isn't a photo we can read."));
      i.src = url;
    });
    const scale = Math.min(1, 512 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const USERNAME = /^[a-z0-9][a-z0-9._@+-]{1,63}$/;
/** Same rule as the server and the app: 10-digit Indian mobile (6–9), optional 0 / +91, or + country code. */
const phoneOk = (v: string) => {
  const t = v.replace(/[\s()-]/g, "");
  if (t.startsWith("+91")) return /^\+91[6-9]\d{9}$/.test(t);
  return /^0?[6-9]\d{9}$/.test(t) || /^\+[1-9]\d{7,14}$/.test(t);
};

/** Most digits a mobile number can have: 10 (11 with a leading 0), +91 and 10, or 15 with another country code. */
function maxPhoneDigits(text: string): number {
  const t = text.replace(/\s/g, "");
  if (t.startsWith("+91")) return 12;
  if (t.startsWith("+")) return 15;
  if (t.startsWith("0")) return 11;
  return 10;
}

/** What the mobile field accepts as you type: digits, spaces, one "+" at the start, and no more digits than a number has. */
function limitPhone(next: string, prev: string): string {
  const t = next.replace(/[^0-9+ ]/g, "");
  if (t.indexOf("+") > 0 || (t.match(/\+/g)?.length ?? 0) > 1) return prev;
  return t.replace(/\D/g, "").length > maxPhoneDigits(t) ? prev : t;
}

/**
 * Add user (all details; the password is generated if left empty), or Edit details of an existing user
 * (name, email, mobile, photo; the username can't change and passwords are reset from the menu).
 */
function UserForm({
  user,
  onCancel,
  onSaved,
  onExpired,
}: {
  user?: User;
  onCancel: () => void;
  onSaved: (created?: Credentials) => void;
  onExpired: (message: string) => void;
}) {
  const editing = !!user;
  const [username, setUsername] = useState(user?.username ?? "");
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [password, setPassword] = useState("");
  // undefined: unchanged; a data URL: new photo; null: remove it.
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  const preview = photo === undefined ? (user?.photoUrl ?? null) : photo;
  const problems: Record<string, string | null> = {
    username: editing || USERNAME.test(username.trim().toLowerCase()) ? null : "2–64 characters: letters, numbers and . _ @ - (no spaces).",
    name: name.trim().length >= 2 ? null : "Enter the full name.",
    email: EMAIL.test(email.trim()) ? null : "Enter a valid email, e.g. name@company.com.",
    phone: phoneOk(phone)
      ? null
      : phone.replace(/\s/g, "").startsWith("+91")
        ? "After +91, enter the 10-digit mobile number (starts with 6–9)."
        : "10-digit mobile starting with 6–9, or with the country code (+…).",
    password: editing || !password || password.length >= 8 ? null : "At least 8 characters (or leave empty to generate one).",
  };
  const valid = Object.values(problems).every((p) => p === null);
  const show = (k: string) => (touched || (k === "username" ? username : k === "name" ? name : k === "email" ? email : k === "phone" ? phone : password)) && problems[k];

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      setPhoto(await shrinkPhoto(file));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { name: name.trim(), email: email.trim(), phone: phone.trim() };
      if (photo !== undefined) body.photo = photo;
      if (editing) {
        await api("PATCH", `/admin/api/users/${encodeURIComponent(user.username)}`, body);
        onSaved();
      } else {
        body.username = username.trim().toLowerCase();
        if (password) body.password = password;
        const r = await api<{ username: string; password: string }>("POST", "/admin/api/users", body);
        onSaved({ title: `Created ${r.username}`, username: r.username, password: r.password });
      }
    } catch (err) {
      if (err instanceof Expired) onExpired(err.message);
      else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const field = (k: string, label: string, input: React.ReactNode, hint?: string) => (
    <label>
      {label}
      {input}
      {show(k) ? <span className="field-error">{problems[k]}</span> : hint ? <span className="hint">{hint}</span> : null}
    </label>
  );

  return (
    <form className="user-form" onSubmit={submit} noValidate>
      <div className="drawer-body">
        <div className="photo-row">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="avatar big" src={preview} alt="Profile photo" />
          ) : (
            <Avatar user={{ username: username || "?", name, photoUrl: null }} size={72} />
          )}
          <div className="photo-actions">
            <label className="file-btn">
              {preview ? "Change photo" : "Add profile photo"}
              <input type="file" accept="image/*" onChange={pick} />
            </label>
            {preview && (
              <button type="button" className="link" onClick={() => setPhoto(null)}>
                Remove photo
              </button>
            )}
            <span className="hint">Optional. JPG or PNG; it's cropped to a square.</span>
          </div>
        </div>
        <div className="grid">
          {field(
            "username",
            "Username",
            <input
              required
              maxLength={64}
              placeholder="e.g. asha"
              autoComplete="off"
              autoFocus={!editing}
              disabled={editing}
              value={username}
              onChange={(e) => setUsername(e.target.value.replace(/\s/g, ""))}
            />,
            editing ? "The username can't be changed." : "They log in with this (or their email).",
          )}
          {field("name", "Full name", <input required maxLength={100} placeholder="e.g. Asha Patel" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />)}
          {field(
            "email",
            "Email",
            <input
              required
              type="email"
              maxLength={100}
              placeholder="asha@company.com"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value.replace(/\s/g, ""))}
            />,
          )}
          {field(
            "phone",
            "Mobile number",
            <input
              required
              type="tel"
              maxLength={20}
              inputMode="tel"
              placeholder="98765 43210 or +91 98765 43210"
              autoComplete="off"
              value={phone}
              onChange={(e) => setPhone((prev) => limitPhone(e.target.value, prev))}
            />,
          )}
          {!editing &&
            field(
              "password",
              "Password",
              <input
                minLength={8}
                maxLength={200}
                placeholder="Leave empty to generate one"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />,
            )}
        </div>
        {error && <p className="error">{error}</p>}
      </div>
      <footer className="drawer-foot">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="primary" type="submit" disabled={busy || (touched && !valid)}>
          {busy ? "Saving…" : editing ? "Save changes" : "Create user"}
        </button>
      </footer>
    </form>
  );
}
