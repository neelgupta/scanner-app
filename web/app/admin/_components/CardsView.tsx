"use client";

/**
 * Cards: every card from every user. The server stores each scan as it's read (all app versions), and the app marks it
 * saved when the user saves it. Cards saved before the server kept them are only in users' own Google Sheets.
 */
import { SearchSelect } from "./SearchSelect";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Expired, adminImage, api, fmtDate, useAdmin } from "./client";
import { csvTime, downloadCsv } from "./csv";

type Rec = Record<string, string | null>;
export type AdminCard = {
  id: string;
  created: string;
  record: Rec;
  hasFront: boolean;
  hasBack: boolean;
  drive: "synced" | "not_synced";
  savedAt: string | null;
  deletedAt: string | null;
  username: string;
  name: string | null;
};
type Result = {
  cards: AdminCard[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    saved: number;
    scanned: number;
    removed: number;
    notSynced: number;
    users: number;
    today: number;
  };
  users: { username: string; name: string | null }[];
  /** Only the signed-in account's cards (anyone with a role). */
  own?: boolean;
};

/** The Sheet's columns, in order (details and CSV). */
const COLUMNS = [
  "Date",
  "Name",
  "Designation",
  "Business",
  "Address",
  "City",
  "State",
  "Country",
  "Zip Code",
  "Website",
  "Category",
  "Social Media",
  "Notes",
  "Email1",
  "Email2",
  "Contact1",
  "Contact2",
  "Contact3",
  "Event",
  "Tags",
  "Status",
  "Conversation Note",
  "Source",
];

const n = (v: number) => v.toLocaleString("en-IN");
const v = (r: Rec, k: string) => r[k]?.trim() || "";

export function stateOf(c: AdminCard): {
  label: string;
  cls: string;
  title?: string;
} {
  if (c.deletedAt)
    return {
      label: "Deleted by user",
      cls: "pay",
      title: `Deleted ${new Date(c.deletedAt).toLocaleString()}`,
    };
  if (!c.savedAt)
    return {
      label: "Scanned",
      cls: "pay created",
      title:
        "Read by the server. Older app versions save it to the user's Sheet themselves.",
    };
  if (c.drive === "synced")
    return { label: "Saved · in Sheet", cls: "pay paid" };
  return {
    label: "Saved · not synced",
    cls: "pay created",
    title: "Saved in the app; not in the user's Google Sheet yet",
  };
}

export default function CardsView() {
  const { onExpired, base = "/admin" } = useAdmin();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const user = params.get("user") ?? "";
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const kind = params.get("kind") ?? "";
  const page = Math.max(Number(params.get("page")) || 1, 1);
  const [search, setSearch] = useState(q);
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const query = useCallback(
    (extra: Record<string, string> = {}) => {
      const s = new URLSearchParams(extra);
      if (q) s.set("q", q);
      if (user) s.set("user", user);
      if (from) s.set("from", from);
      if (to) s.set("to", to);
      if (kind === "not_synced") s.set("drive", "not_synced");
      else if (kind) s.set("kind", kind);
      return s;
    },
    [q, user, from, to, kind],
  );

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(
        await api<Result>(
          "GET",
          `/admin/api/cards?${query({ page: String(page) })}`,
        ),
      );
    } catch (e) {
      if (e instanceof Expired) onExpired(e.message);
      else setError((e as Error).message);
    }
  }, [onExpired, query, page]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => setSearch(q), [q]);

  /** Filters live in the address, so a view can be bookmarked. Changing one goes back to page 1. */
  const setParams = (changes: Record<string, string | null>) => {
    const s = new URLSearchParams(params.toString());
    if (!("page" in changes)) s.delete("page");
    for (const [k, val] of Object.entries(changes)) {
      if (!val) s.delete(k);
      else s.set(k, val);
    }
    const qs = s.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = await api<Result>(
        "GET",
        `/admin/api/cards?${query({ all: "1" })}`,
      );
      downloadCsv(`nokard-cards-${new Date().toISOString().slice(0, 10)}.csv`, [
        ["User", "Full name", ...COLUMNS, "State", "Stored on server"],
        ...all.cards.map((c) => [
          c.username,
          c.name ?? "",
          ...COLUMNS.map((k) => v(c.record, k)),
          stateOf(c).label,
          csvTime(c.created),
        ]),
      ]);
    } catch (e) {
      if (e instanceof Expired) onExpired(e.message);
      else setError((e as Error).message);
    } finally {
      setExporting(false);
    }
  };

  if (!data)
    return (
      <section>
        {error ? (
          <p className="error">{error}</p>
        ) : (
          <p className="center">Loading…</p>
        )}
      </section>
    );

  const filtered = !!(q || user || from || to || kind);
  const pages = Math.max(Math.ceil(data.total / data.pageSize), 1);
  const sm = data.summary;

  return (
    <section>
      <div className="head">
        <div>
          <h1>{data.own ? "Your cards" : "Cards"}</h1>
          <p className="muted">
            {data.own
              ? "Every card you scan, stored on the server as it's read (photos included), and whether you saved it."
              : "Every card your users scan, stored on the server as it's read (photos included), and whether they saved it."}
          </p>
        </div>
        <button onClick={exportCsv} disabled={exporting || data.total === 0}>
          {exporting ? "Exporting…" : "Export CSV"}
        </button>
      </div>

      <div className="tiles">
        <Tile
          label="Cards"
          value={n(sm.saved + sm.scanned)}
          sub={data.own ? undefined : `${n(sm.users)} ${sm.users === 1 ? "user" : "users"}`}
        />
        <Tile
          label="Saved in the app"
          value={n(sm.saved)}
          sub={
            sm.notSynced
              ? `${n(sm.notSynced)} not in a Sheet yet`
              : "all in Sheets"
          }
        />
        <Tile
          label="Scanned"
          value={n(sm.scanned)}
          sub="older app versions save these to the Sheet themselves"
        />
        <Tile label="Last 24 hours" value={n(sm.today)} />
        {sm.removed > 0 && (
          <Tile
            label="Deleted by users"
            value={n(sm.removed)}
            sub="kept here"
          />
        )}
        {filtered && (
          <Tile
            label="Matching"
            value={n(data.total)}
            sub="with these filters"
          />
        )}
      </div>

      <div className="toolbar ai-toolbar">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setParams({ q: search.trim() || null });
          }}
        >
          <input
            type="search"
            placeholder="Search name, company, phone, email, notes…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onBlur={() =>
              search.trim() !== q && setParams({ q: search.trim() || null })
            }
            aria-label="Search cards"
            style={{ minWidth: 280 }}
          />
        </form>
        {!data.own && (
          <SearchSelect
            label="User"
            allLabel="All users"
            placeholder="Search name or username…"
            value={user}
            options={data.users.map((u) => ({ value: u.username, label: u.name || u.username, sub: u.name ? u.username : undefined }))}
            onChange={(v) => setParams({ user: v || null })}
          />
        )}
        <SearchSelect
          label="State"
          allLabel="All cards"
          placeholder="Search states…"
          value={kind}
          options={[
            { value: "saved", label: "Saved in the app" },
            { value: "not_synced", label: "Saved · not in Sheet yet" },
            { value: "scanned", label: "Scanned" },
            { value: "removed", label: "Deleted by users" },
          ]}
          onChange={(v) => setParams({ kind: v || null })}
        />
        <div className="date-pair">
          <label>
            From
            <input
              type="date"
              value={from}
              max={to || undefined}
              onChange={(e) => setParams({ from: e.target.value || null })}
            />
          </label>
          <span aria-hidden="true">–</span>
          <label>
            To
            <input
              type="date"
              value={to}
              min={from || undefined}
              onChange={(e) => setParams({ to: e.target.value || null })}
            />
          </label>
        </div>
        {filtered && (
          <button
            className="link"
            onClick={() =>
              setParams({
                q: null,
                user: null,
                from: null,
                to: null,
                kind: null,
              })
            }
          >
            Clear filters
          </button>
        )}
      </div>

      {error && <p className="error">{error}</p>}

      <div className="card list">
        {data.cards.length === 0 ? (
          <p className="muted pad">
            {filtered
              ? "No cards match these filters."
              : "No cards yet. They appear here as users scan."}
          </p>
        ) : (
          <table className="compact cards-table">
            <thead>
              <tr>
                <th>Photo</th>
                <th>Date</th>
                {!data.own && <th>User</th>}
                <th>Name</th>
                <th>Business</th>
                <th>Mobile</th>
                <th>Email</th>
                <th>City</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {data.cards.map((c) => {
                const r = c.record;
                const st = stateOf(c);
                return (
                  <tr
                    key={c.id}
                    onClick={() => router.push(`${base}/cards/${c.id}`)}
                    style={{ cursor: "pointer" }}
                    title="Open this card"
                  >
                    <td className="c-photo">
                      <Thumb card={c} onExpired={onExpired} />
                    </td>
                    <td className="c-date" title={new Date(c.created).toLocaleString()}>
                      {v(r, "Date").slice(0, 16) || fmtDate(c.created)}
                    </td>
                    {!data.own && (
                      <td className="c-user">
                        {c.username}
                        {c.name && <div className="name">{c.name}</div>}
                      </td>
                    )}
                    <td className="c-name">
                      <strong>{v(r, "Name") || "—"}</strong>
                      {v(r, "Designation") && (
                        <div className="name">{v(r, "Designation")}</div>
                      )}
                    </td>
                    <td className="c-business">{v(r, "Business") || "—"}</td>
                    <td className="mono c-mobile">
                      {v(r, "Contact1") || v(r, "Contact2") || "—"}
                    </td>
                    <td className="c-email">{v(r, "Email1") || v(r, "Email2") || "—"}</td>
                    <td className="c-city">{v(r, "City") || "—"}</td>
                    <td className="c-state">
                      <span className={st.cls} title={st.title}>
                        {st.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {pages > 1 && (
        <div className="toolbar" style={{ justifyContent: "center" }}>
          <button
            disabled={page <= 1}
            onClick={() => setParams({ page: String(page - 1) })}
          >
            ← Previous
          </button>
          <span className="muted">
            Page {page} of {pages} · {n(data.total)} cards
          </span>
          <button
            disabled={page >= pages}
            onClick={() => setParams({ page: String(page + 1) })}
          >
            Next →
          </button>
        </div>
      )}

      <p className="muted small">
        Cards saved before the server started keeping them are only in each
        user&apos;s own Google Sheet.
      </p>
    </section>
  );
}

/** The card's front photo, small, in the list (click the row for the full size). */
function Thumb({
  card,
  onExpired,
}: {
  card: AdminCard;
  onExpired: (m: string) => void;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!card.hasFront) return;
    let url: string | null = null;
    let live = true;
    adminImage(`/admin/api/cards/${card.id}/photo?thumb=1`)
      .then((u) => {
        url = u;
        if (!live) return;
        if (u) setSrc(u);
        else setFailed(true);
      })
      .catch((e) => {
        if (e instanceof Expired) onExpired(e.message);
        else if (live) setFailed(true);
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [card.id, card.hasFront, onExpired]);

  const box = {
    width: 72,
    height: 46,
    borderRadius: 6,
    border: "1px solid var(--line, #ddd)",
    display: "block",
  } as const;
  if (!card.hasFront || failed)
    return <span className="no-photo">No photo</span>;
  if (!src) return <span style={{ ...box, background: "var(--bg)" }} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="Card" style={{ ...box, objectFit: "cover" }} />;
}

function Tile({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {sub && <div className="tile-sub">{sub}</div>}
    </div>
  );
}
