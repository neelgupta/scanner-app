"use client";

/**
 * Live map (admins only): everyone with My network on, where they were last seen, updated every few seconds. While
 * the page is open it draws a trail behind each person who moves, so walking, driving and sitting still can be told
 * apart. Test members from `npm run network-sim` are marked TEST.
 */
import "leaflet/dist/leaflet.css";
import type * as Leaflet from "leaflet";
import { useEffect, useRef, useState } from "react";
import { Expired, api, timeAgo, useAdmin } from "./client";

type Member = {
  id: string;
  username: string;
  name: string;
  phone: string | null;
  lat: number;
  lng: number;
  updated: string;
  stale: boolean;
  test: boolean;
};

const POLL_MS = 3000;
/** Points kept per trail (about 10 minutes at one point every 3 s). */
const TRAIL = 200;

/** Meters between two points (good enough at these distances). */
function meters(a: [number, number], b: [number, number]): number {
  const r = 6371000;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(x)));
}

type Track = { points: [number, number][]; times: number[] };

/** Speed over the last minute of the trail, in km/h (0: hasn't moved). */
function speedKmh(t: Track | undefined): number {
  if (!t || t.points.length < 2) return 0;
  const now = t.times[t.times.length - 1];
  let i = t.times.length - 1;
  while (i > 0 && now - t.times[i - 1] <= 60_000) i--;
  const secs = (now - t.times[i]) / 1000;
  if (secs <= 0) return 0;
  let m = 0;
  for (let k = i + 1; k < t.points.length; k++) m += meters(t.points[k - 1], t.points[k]);
  return (m / secs) * 3.6;
}

function motion(kmh: number): { label: string; color: string } {
  if (kmh < 0.5) return { label: "Sitting still", color: "#6b7280" };
  if (kmh < 7) return { label: `Walking · ${kmh.toFixed(1)} km/h`, color: "#15803d" };
  return { label: `Moving fast · ${Math.round(kmh)} km/h`, color: "#b45309" };
}

/** "Rahul Verma (test)" → "RV": words in brackets and anything that isn't a letter are left out. */
const initials = (name: string) =>
  name
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^\p{L}\s]/gu, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p, i, a) => (i === 0 || i === a.length - 1 ? p[0] : ""))
    .join("")
    .toUpperCase() || "?";

export default function NetworkView() {
  const { me, onExpired } = useAdmin();
  const box = useRef<HTMLDivElement>(null);
  const L = useRef<typeof Leaflet | null>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const layers = useRef(new Map<string, { marker: Leaflet.Marker; line: Leaflet.Polyline }>());
  const tracks = useRef(new Map<string, Track>());
  const fitted = useRef(false);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showStale, setShowStale] = useState(false);
  const [, tick] = useState(0);

  // The map (Leaflet needs the browser, so it's loaded here rather than imported at the top).
  useEffect(() => {
    let gone = false;
    (async () => {
      const leaflet = await import("leaflet");
      if (gone || !box.current || map.current) return;
      L.current = leaflet;
      map.current = leaflet.map(box.current, { zoomControl: true }).setView([20.6, 78.9], 5);
      leaflet
        .tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: "© OpenStreetMap contributors",
          // The admin panel sends no Referer (next.config.ts), but OpenStreetMap blocks map images without one
          // (their tile usage policy). Only the site's address is sent, not the page.
          referrerPolicy: "strict-origin-when-cross-origin",
        })
        .addTo(map.current);
      tick((n) => n + 1);
    })();
    return () => {
      gone = true;
      map.current?.remove();
      map.current = null;
      layers.current.clear();
    };
  }, []);

  // Who's where, every few seconds.
  useEffect(() => {
    if (!me?.admin) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const r = await api<{ members: Member[] }>("GET", "/admin/api/network");
        if (stop) return;
        const now = Date.now();
        for (const m of r.members) {
          const t = tracks.current.get(m.id) ?? { points: [], times: [] };
          const last = t.points[t.points.length - 1];
          if (!last || last[0] !== m.lat || last[1] !== m.lng) {
            t.points.push([m.lat, m.lng]);
            t.times.push(now);
          } else {
            // Same place: still counts as time passing (so speed drops to 0 when they stop).
            t.times[t.times.length - 1] = now;
            if (t.points.length === 1) t.times[0] = now;
          }
          if (t.points.length > TRAIL) {
            t.points.shift();
            t.times.shift();
          }
          tracks.current.set(m.id, t);
        }
        setMembers(r.members);
        setError(null);
      } catch (e) {
        if (e instanceof Expired) return onExpired(e.message);
        if (!stop) setError((e as Error).message);
      } finally {
        if (!stop) timer = setTimeout(load, POLL_MS);
      }
    };
    load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [me?.admin, onExpired]);

  const shown = (members ?? []).filter((m) => showStale || !m.stale);

  // Markers and trails follow the list.
  useEffect(() => {
    const leaflet = L.current;
    const m = map.current;
    if (!leaflet || !m) return;
    const seen = new Set<string>();
    for (const p of shown) {
      seen.add(p.id);
      const kmh = speedKmh(tracks.current.get(p.id));
      const mo = motion(kmh);
      const color = p.stale ? "#9ca3af" : mo.color;
      const icon = leaflet.divIcon({
        className: "",
        iconSize: [36, 36],
        iconAnchor: [18, 18],
        html: `<div style="width:36px;height:36px;border-radius:50%;background:${color};color:#fff;display:grid;place-items:center;font:800 13px system-ui;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.3)">${initials(p.name)}</div>`,
      });
      const tip = `<b>${p.name.replace(/</g, "&lt;")}</b>${p.test ? " (test)" : ""}<br>${p.stale ? "Not seen for a while" : mo.label}<br>Seen ${timeAgo(p.updated)}`;
      const trail = tracks.current.get(p.id)?.points ?? [[p.lat, p.lng]];
      const have = layers.current.get(p.id);
      if (have) {
        have.marker.setLatLng([p.lat, p.lng]).setIcon(icon).setTooltipContent(tip);
        have.line.setLatLngs(trail).setStyle({ color });
      } else {
        const line = leaflet.polyline(trail, { color, weight: 3, opacity: 0.7 }).addTo(m);
        const marker = leaflet.marker([p.lat, p.lng], { icon }).bindTooltip(tip, { direction: "top", offset: [0, -16] }).addTo(m);
        layers.current.set(p.id, { marker, line });
      }
    }
    for (const [id, l] of layers.current) {
      if (seen.has(id)) continue;
      l.marker.remove();
      l.line.remove();
      layers.current.delete(id);
    }
    // The first time there's someone to show: zoom to fit them all.
    if (!fitted.current && shown.length) {
      fitted.current = true;
      m.fitBounds(leaflet.latLngBounds(shown.map((p) => [p.lat, p.lng] as [number, number])).pad(0.3), { maxZoom: 15 });
    }
  });

  const focus = (p: Member) => {
    map.current?.setView([p.lat, p.lng], Math.max(map.current.getZoom(), 15));
    layers.current.get(p.id)?.marker.openTooltip();
  };

  const fitAll = () => {
    if (!L.current || !map.current || !shown.length) return;
    map.current.fitBounds(L.current.latLngBounds(shown.map((p) => [p.lat, p.lng] as [number, number])).pad(0.3), { maxZoom: 15 });
  };

  if (me && !me.admin) return <p className="center">Only admins can see the Live map.</p>;

  const live = (members ?? []).filter((m) => !m.stale).length;
  const stale = (members ?? []).length - live;

  return (
    <>
      <div className="head">
        <div>
          <h1>Live map</h1>
          <p className="muted">
            Everyone with My network on. Updates every {POLL_MS / 1000} s; a trail shows where people moved while this page is open.
          </p>
        </div>
        <div className="row">
          {stale > 0 && (
            <label className="row small" style={{ marginTop: 0 }}>
              <input type="checkbox" checked={showStale} onChange={(e) => setShowStale(e.target.checked)} /> Show {stale} not seen in 24 h
            </label>
          )}
          <button onClick={fitAll} disabled={!shown.length}>
            Fit all
          </button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 300px", gap: 16, alignItems: "start" }}>
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <div ref={box} style={{ height: "calc(100vh - 210px)", minHeight: 420 }} />
        </div>
        <div className="card" style={{ padding: 12, maxHeight: "calc(100vh - 210px)", overflowY: "auto" }}>
          <p className="muted" style={{ margin: "4px 6px 10px" }}>
            {members == null ? "Loading…" : `${live} active now`}
          </p>
          {members != null && !shown.length && (
            <p className="muted small" style={{ margin: 6 }}>
              Nobody yet. Turn on My network in the app, or add test members: <code>npm run network-sim -- --near &lt;username&gt;</code>
            </p>
          )}
          {shown.map((p) => {
            const mo = motion(speedKmh(tracks.current.get(p.id)));
            return (
              <button
                key={p.id}
                onClick={() => focus(p)}
                style={{ display: "flex", gap: 10, alignItems: "center", width: "100%", textAlign: "left", border: "none", background: "none", padding: "8px 6px", borderRadius: 10 }}
              >
                <span
                  className="avatar initials"
                  style={{ width: 32, height: 32, fontSize: 12, color: "#fff", background: p.stale ? "#9ca3af" : mo.color }}
                >
                  {initials(p.name)}
                </span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ fontWeight: 700 }}>{p.name}</span>
                  {p.test && (
                    <span className="badge" style={{ marginLeft: 6 }}>
                      TEST
                    </span>
                  )}
                  <span className="muted" style={{ display: "block", margin: 0, fontSize: 12.5 }}>
                    {p.stale ? "Not seen for a while" : mo.label} · {timeAgo(p.updated)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
