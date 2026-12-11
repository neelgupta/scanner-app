"use client";

/** One card (admin → Cards → a card): the photos the user scanned and everything read from it or added in the app. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { type AdminCard, stateOf } from "./CardsView";
import { Expired, adminImage, api, timeAgo, useAdmin } from "./client";

const v = (r: AdminCard["record"], k: string) => r[k]?.trim() || null;
const when = (iso: string | null) =>
  iso
    ? `${new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} · ${timeAgo(iso)}`
    : null;

export default function CardDetailView({ id }: { id: string }) {
  const { me, onExpired, base = "/admin" } = useAdmin();
  const router = useRouter();
  const [card, setCard] = useState<AdminCard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ card: AdminCard }>(
      "GET",
      `/admin/api/cards/${encodeURIComponent(id)}`,
    )
      .then((d) => setCard(d.card))
      .catch((e) => {
        if (e instanceof Expired) onExpired(e.message);
        else setError((e as Error).message);
      });
  }, [id, onExpired]);

  // Back to the list as it was (filters, page), or to the list when opened directly.
  const back = (
    <Link
      href={`${base}/cards`}
      className="back-link"
      onClick={(e) => {
        if (window.history.length > 1) {
          e.preventDefault();
          router.back();
        }
      }}
    >
      ← Cards
    </Link>
  );

  if (!card)
    return (
      <section>
        {back}
        {error ? (
          <p className="error">{error}</p>
        ) : (
          <p className="center">Loading…</p>
        )}
      </section>
    );

  const r = card.record;
  const st = stateOf(card);
  const phones = ["Contact1", "Contact2", "Contact3"]
    .map((k) => v(r, k))
    .filter((x): x is string => !!x);
  const emails = ["Email1", "Email2"]
    .map((k) => v(r, k))
    .filter((x): x is string => !!x);
  const website = v(r, "Website");
  const address = [
    v(r, "Address"),
    v(r, "City"),
    v(r, "State"),
    v(r, "Zip Code"),
    v(r, "Country"),
  ]
    .filter(Boolean)
    .join(", ");
  const tags = (v(r, "Tags") ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  const name = v(r, "Name") || v(r, "Business") || "Unnamed card";
  const role = [v(r, "Designation"), v(r, "Name") ? v(r, "Business") : null]
    .filter(Boolean)
    .join(" · ");
  const source =
    v(r, "Source") === "Chat"
      ? "Chat"
      : v(r, "Source") === "Scan"
        ? "Camera scan"
        : null;
  const social = v(r, "Social Media");
  const category = v(r, "Category");
  const note = v(r, "Conversation Note");
  const more = v(r, "Notes");
  const hasContact =
    phones.length || emails.length || website || address || category || social;

  return (
    <section className="cd">
      {back}

      <div className="cd-layout">
        {/* Left: the photos the user scanned, and anything else printed on the card */}
        <aside className="cd-side">
          <div className="card cd-photos">
            <Photos card={card} onExpired={onExpired} />
          </div>
          {more && (
            <div className="card">
              <h2>More from the card</h2>
              <p className="cd-more">{more}</p>
            </div>
          )}
        </aside>

        <div className="cd-main">
          {/* Who's on the card, and how to reach them */}
          <div className="card">
            <div className="cd-head">
              <div style={{ minWidth: 0 }}>
                <h1>{name}</h1>
                {role && <p className="cd-role">{role}</p>}
                <div className="cd-chips">
                  <span className={st.cls} title={st.title}>
                    {st.label}
                  </span>
                  {category && <span className="pay">{category}</span>}
                  {source && <span className="pay">via {source}</span>}
                </div>
              </div>
              <div className="cd-actions">
                {phones[0] && (
                  <a className="cd-btn" href={`tel:${phones[0]}`}>
                    <Icon d={ICONS.phone} /> Call
                  </a>
                )}
                {emails[0] && (
                  <a className="cd-btn" href={`mailto:${emails[0]}`}>
                    <Icon d={ICONS.mail} /> Email
                  </a>
                )}
              </div>
            </div>

            {hasContact ? (
              <div className="cd-contact">
                {phones.length > 0 && (
                  <Row icon={ICONS.phone} label={phones.length > 1 ? "Mobiles" : "Mobile"}>
                    {phones.map((p) => (
                      <div key={p}>
                        <a href={`tel:${p}`}>{p}</a>
                      </div>
                    ))}
                  </Row>
                )}
                {emails.length > 0 && (
                  <Row icon={ICONS.mail} label={emails.length > 1 ? "Emails" : "Email"}>
                    {emails.map((e) => (
                      <div key={e}>
                        <a href={`mailto:${e}`}>{e}</a>
                      </div>
                    ))}
                  </Row>
                )}
                {website && (
                  <Row icon={ICONS.globe} label="Website">
                    <a
                      href={/^https?:\/\//i.test(website) ? website : `https://${website}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {website}
                    </a>
                  </Row>
                )}
                {social && (
                  <Row icon={ICONS.at} label="Social media">
                    {social}
                  </Row>
                )}
                {address && (
                  <Row icon={ICONS.pin} label="Address" wide>
                    {address}
                  </Row>
                )}
              </div>
            ) : (
              <p className="muted" style={{ margin: "16px 0 0" }}>
                No contact details were read from this card.
              </p>
            )}
          </div>

          <div className="cd-pair">
            {/* What the user added in the app */}
            <div className="card">
              <h2>Follow-up</h2>
              <dl className="cd-kv">
                <dt>Status</dt>
                <dd>
                  <span className="pay">{v(r, "Status") ?? "New"}</span>
                </dd>
                <dt>Event</dt>
                <dd>{v(r, "Event") ?? <Dash />}</dd>
                <dt>Tags</dt>
                <dd>
                  {tags.length ? (
                    <span className="cd-chips" style={{ margin: 0 }}>
                      {tags.map((t) => (
                        <span key={t} className="pay">
                          {t}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <Dash />
                  )}
                </dd>
              </dl>
              <div className="cd-note">
                <span className="fact-label">Conversation note</span>
                {note ? <p>{note}</p> : <p className="muted">No note added.</p>}
              </div>
            </div>

            {/* Where it came from */}
            <div className="card">
              <h2>Record</h2>
              <dl className="cd-kv">
                <dt>User</dt>
                <dd>
                  {me.admin ? (
                    <Link href={`/admin/users/${encodeURIComponent(card.username)}`}>{card.name ?? card.username}</Link>
                  ) : (
                    (card.name ?? card.username)
                  )}
                  {card.name && <div className="muted cd-sub">{card.username}</div>}
                </dd>
                <dt>Sent from</dt>
                <dd>{source ?? <Dash />}</dd>
                <dt>Date on the card</dt>
                <dd>{v(r, "Date") ?? <Dash />}</dd>
                <dt>Scanned</dt>
                <dd>{when(card.created) ?? <Dash />}</dd>
                <dt>Saved in the app</dt>
                <dd>{when(card.savedAt) ?? (card.deletedAt ? <Dash /> : "Not marked saved")}</dd>
                <dt>Google Sheet</dt>
                <dd>
                  {card.savedAt
                    ? card.drive === "synced"
                      ? "In the user's Sheet"
                      : "Not synced yet"
                    : "Older app versions save it themselves"}
                </dd>
                {card.deletedAt && (
                  <>
                    <dt>Deleted by the user</dt>
                    <dd>{when(card.deletedAt)}</dd>
                  </>
                )}
              </dl>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

const Dash = () => <span className="muted">—</span>;

/** Simple line icons (24×24, stroked). */
const ICONS = {
  phone:
    "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z",
  mail: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm18 2-10 7L2 6",
  globe:
    "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z",
  pin: "M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0zM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  at: "M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.9 7.9M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
};

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** A contact detail with its icon. */
function Row({
  icon,
  label,
  wide,
  children,
}: {
  icon: string;
  label: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={wide ? "cd-row wide" : "cd-row"}>
      <span className="cd-ico">
        <Icon d={icon} />
      </span>
      <div style={{ minWidth: 0 }}>
        <span className="fact-label">{label}</span>
        <div className="cd-val">{children}</div>
      </div>
    </div>
  );
}

/** The front and back photos, large; click to open full size. */
function Photos({
  card,
  onExpired,
}: {
  card: AdminCard;
  onExpired: (m: string) => void;
}) {
  const [front, setFront] = useState<string | null>(null);
  const [back, setBack] = useState<string | null>(null);

  useEffect(() => {
    const urls: string[] = [];
    let live = true;
    const load = (side: "front" | "back", set: (u: string | null) => void) =>
      adminImage(
        `/admin/api/cards/${card.id}/photo${side === "back" ? "?side=back" : ""}`,
      )
        .then((u) => {
          if (u) urls.push(u);
          if (live) set(u);
        })
        .catch((e) => {
          if (e instanceof Expired) onExpired(e.message);
        });
    if (card.hasFront) load("front", setFront);
    if (card.hasBack) load("back", setBack);
    return () => {
      live = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [card.id, card.hasFront, card.hasBack, onExpired]);

  if (!card.hasFront && !card.hasBack)
    return (
      <div
        className="muted"
        style={{
          width: "100%",
          aspectRatio: "16 / 10",
          display: "grid",
          placeItems: "center",
          background: "var(--bg)",
          borderRadius: 8,
          margin: 0,
        }}
      >
        No photo
      </div>
    );

  const shown = [
    card.hasFront ? { label: "Front", src: front } : null,
    card.hasBack ? { label: "Back", src: back } : null,
  ].filter((x): x is { label: string; src: string | null } => !!x);
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {shown.map((p) => (
        <figure key={p.label} style={{ margin: 0 }}>
          {p.src ? (
            <a
              href={p.src}
              target="_blank"
              rel="noreferrer"
              title="Open full size"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={p.src}
                alt={`Card ${p.label.toLowerCase()}`}
                style={{
                  width: "100%",
                  borderRadius: 8,
                  display: "block",
                  border: "1px solid var(--border)",
                }}
              />
            </a>
          ) : (
            <div
              className="muted"
              style={{
                width: "100%",
                aspectRatio: "16 / 10",
                display: "grid",
                placeItems: "center",
                background: "var(--bg)",
                borderRadius: 8,
                margin: 0,
              }}
            >
              Loading photo…
            </div>
          )}
          {shown.length > 1 && (
            <figcaption className="cd-caption">
              {p.label}
            </figcaption>
          )}
        </figure>
      ))}
    </div>
  );
}
