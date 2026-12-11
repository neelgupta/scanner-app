"use client";

/**
 * Clicks: who clicked the buttons in your template emails (the same report as Clicks in the app). Every button link
 * goes through the server (/email/click/…), which counts the click and sends the person on.
 */
import { useCallback, useEffect, useState } from "react";
import { timeAgo } from "../../admin/_components/client";
import { type ClickReport, type OverallReport, api, localTz, useAct } from "./client";

const n = (x: number) => x.toLocaleString("en-IN");
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {sub && <div className="tile-sub">{sub}</div>}
    </div>
  );
}

export default function ClicksView() {
  const [overall, setOverall] = useState<OverallReport | null>(null);
  const [templates, setTemplates] = useState<ClickReport[]>([]);
  const [error, setError] = useState<string | null>(null);
  const act = useAct(setError);

  const load = useCallback(
    () =>
      act(async () => {
        const r = await api<{ overall: OverallReport; templates: ClickReport[] }>("GET", `/email/report?tz=${encodeURIComponent(localTz())}`);
        setOverall(r.overall);
        setTemplates(r.templates);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const maxDay = Math.max(1, ...(overall?.days ?? []).map((d) => Math.max(d.sent, d.clicks)));

  return (
    <section>
      <div className="head">
        <div>
          <h1>Clicks</h1>
          <p className="muted">Who clicked the buttons in your template emails. Link checkers in mail apps aren't counted.</p>
        </div>
        <button onClick={load}>Refresh</button>
      </div>
      {error && <p className="error">{error}</p>}
      {overall && (
        <>
          <div className="tiles">
            <Tile label="Emails sent" value={n(overall.sent)} />
            <Tile label="Clicks" value={n(overall.clicks)} />
            <Tile label="People who clicked" value={n(overall.clickedBy)} />
            <Tile label="Click rate" value={pct(overall.clickedBy, overall.sentWithButtons)} sub="Of emails with buttons" />
          </div>

          <div className="card">
            <h2>Last 14 days</h2>
            <div className="portal-days" role="img" aria-label="Emails sent and clicks per day, last 14 days">
              {overall.days.map((d) => (
                <div key={d.day} className="portal-day" title={`${d.day}: ${d.sent} sent, ${d.clicks} clicks`}>
                  <div className="bars">
                    <span className="sent" style={{ height: `${(d.sent / maxDay) * 100}%` }} />
                    <span className="clicks" style={{ height: `${(d.clicks / maxDay) * 100}%` }} />
                  </div>
                  {/* "28 Nov" on wide screens; on a phone just "28", and only every other day (they don't fit). */}
                  <small className="day-long">{new Date(`${d.day}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</small>
                  <small className="day-short">{Number(d.day.slice(8))}</small>
                </div>
              ))}
            </div>
            <p className="muted small-line">
              <span className="portal-key sent" /> Sent <span className="portal-key clicks" /> Clicks
            </p>
          </div>

          <div className="card list">
            <div className="card-head">
              <h2>Latest clicks</h2>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Who</th>
                  <th>Button</th>
                  <th>Template</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {overall.recent.length === 0 && (
                  <tr>
                    <td colSpan={4} className="empty-row">
                      No clicks yet. Add buttons to a template to see who's interested.
                    </td>
                  </tr>
                )}
                {overall.recent.map((r, i) => (
                  <tr key={i}>
                    <td>
                      <strong>{r.name || r.email}</strong>
                      {r.name && <div className="name">{r.email}</div>}
                    </td>
                    <td>{r.label}</td>
                    <td>{r.template ?? <span className="muted">Deleted template</span>}</td>
                    <td title={new Date(r.at).toLocaleString()}>{timeAgo(r.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {templates.map((t) => (
        <div key={t.templateId} className="card list">
          <div className="card-head">
            <div>
              <h2>{t.title}</h2>
              <p className="muted">
                {n(t.sent)} sent · {n(t.clickedBy)} {t.clickedBy === 1 ? "person" : "people"} clicked
              </p>
            </div>
          </div>
          {t.buttons.length > 0 && (
            <table className="compact">
              <thead>
                <tr>
                  <th>Button</th>
                  <th className="num">Clicks</th>
                  <th className="num">People</th>
                </tr>
              </thead>
              <tbody>
                {t.buttons.map((b, i) => (
                  <tr key={i}>
                    <td>
                      <strong>{b.label}</strong>
                      <div className="name">{b.url}</div>
                    </td>
                    <td className="num">{n(b.clicks)}</td>
                    <td className="num">{n(b.people)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {t.people.length > 0 && (
            <table className="compact">
              <thead>
                <tr>
                  <th>Who clicked</th>
                  <th>Buttons</th>
                  <th>Last click</th>
                </tr>
              </thead>
              <tbody>
                {t.people.map((p) => (
                  <tr key={p.cardId + p.email}>
                    <td>
                      <strong>{p.name || p.email}</strong>
                      {p.name && <div className="name">{p.email}</div>}
                    </td>
                    <td>{p.buttons.map((b) => `${b.label} (${b.clicks})`).join(", ")}</td>
                    <td title={new Date(p.last).toLocaleString()}>{timeAgo(p.last)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
    </section>
  );
}
