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
  const { onExpired } = useAdmin();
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
      href="/admin/cards"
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

  return (
    <section className="user-detail">
      {back}

      {/* Who's on the card */}
      <div className="card profile-card" style={{ flexWrap: "wrap" }}>
        <Photos card={card} onExpired={onExpired} />
        <div className="profile-main" style={{ minWidth: 280 }}>
          <h1>{v(r, "Name") || v(r, "Business") || "Unnamed card"}</h1>
          <p className="muted">
            {[v(r, "Designation"), v(r, "Name") ? v(r, "Business") : null]
              .filter(Boolean)
              .join(" · ") || "—"}
            <span
              className={st.cls}
              title={st.title}
              style={{ marginLeft: 10 }}
            >
              {st.label}
            </span>
          </p>
          <div className="profile-facts">
            <Fact label={phones.length > 1 ? "Mobiles" : "Mobile"}>
              {phones.length
                ? phones.map((p) => (
                    <div key={p}>
                      <a href={`tel:${p}`}>{p}</a>
                    </div>
                  ))
                : null}
            </Fact>
            <Fact label={emails.length > 1 ? "Emails" : "Email"}>
              {emails.length
                ? emails.map((e) => (
                    <div key={e}>
                      <a href={`mailto:${e}`}>{e}</a>
                    </div>
                  ))
                : null}
            </Fact>
            <Fact label="Website">
              {website ? (
                <a
                  href={
                    /^https?:\/\//i.test(website)
                      ? website
                      : `https://${website}`
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  {website}
                </a>
              ) : null}
            </Fact>
            <Fact label="Category">{v(r, "Category")}</Fact>
            <Fact label="Address">{address || null}</Fact>
            <Fact label="Social media">{v(r, "Social Media")}</Fact>
          </div>
        </div>
      </div>

      <div className="ai-grid">
        {/* What the user added in the app */}
        <div className="card">
          <h2>Follow-up</h2>
          <div className="profile-facts">
            <Fact label="Status">{v(r, "Status") ?? "New"}</Fact>
            <Fact label="Event">{v(r, "Event")}</Fact>
            <Fact label="Tags">
              {tags.length ? (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {tags.map((t) => (
                    <span key={t} className="pay">
                      {t}
                    </span>
                  ))}
                </div>
              ) : null}
            </Fact>
          </div>
          <div style={{ marginTop: 14 }}>
            <Fact label="Conversation note">
              {v(r, "Conversation Note") ? (
                <div style={{ whiteSpace: "pre-wrap", fontWeight: 500 }}>
                  {v(r, "Conversation Note")}
                </div>
              ) : null}
            </Fact>
          </div>
        </div>

        {/* Where it came from */}
        <div className="card">
          <h2>Record</h2>
          <div className="profile-facts">
            <Fact label="User">
              <Link href={`/admin/users/${encodeURIComponent(card.username)}`}>
                {card.name ? `${card.name} (${card.username})` : card.username}
              </Link>
            </Fact>
            <Fact label="Sent from">
              {v(r, "Source") === "Chat"
                ? "Chat"
                : v(r, "Source") === "Scan"
                  ? "Camera scan"
                  : null}
            </Fact>
            <Fact label="Date on the card">{v(r, "Date")}</Fact>
            <Fact label="Scanned (stored on the server)">
              {when(card.created)}
            </Fact>
            <Fact label="Saved in the app">
              {when(card.savedAt) ??
                (card.deletedAt ? null : "Not marked saved")}
            </Fact>
            <Fact label="Google Sheet">
              {card.savedAt
                ? card.drive === "synced"
                  ? "In the user's Sheet"
                  : "Not synced yet"
                : "Older app versions save it themselves"}
            </Fact>
            {card.deletedAt && (
              <Fact label="Deleted by the user">{when(card.deletedAt)}</Fact>
            )}
          </div>
        </div>
      </div>

      {v(r, "Notes") && (
        <div className="card">
          <h2>More from the card</h2>
          <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{v(r, "Notes")}</p>
        </div>
      )}
    </section>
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
          width: 300,
          height: 190,
          display: "grid",
          placeItems: "center",
          background: "var(--bg)",
          borderRadius: 12,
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
    <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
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
                  width: 320,
                  maxWidth: "100%",
                  borderRadius: 12,
                  display: "block",
                  border: "1px solid var(--line, #ddd)",
                }}
              />
            </a>
          ) : (
            <div
              className="muted"
              style={{
                width: 320,
                height: 200,
                display: "grid",
                placeItems: "center",
                background: "var(--bg)",
                borderRadius: 12,
              }}
            >
              Loading photo…
            </div>
          )}
          {shown.length > 1 && (
            <figcaption className="muted small" style={{ marginTop: 4 }}>
              {p.label}
            </figcaption>
          )}
        </figure>
      ))}
    </div>
  );
}

function Fact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="fact">
      <span className="fact-label">{label}</span>
      <span className="fact-value" style={{ whiteSpace: "normal" }}>
        {children ?? "—"}
      </span>
    </div>
  );
}
