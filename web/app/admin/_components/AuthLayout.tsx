/** The frame of the panel's login screens: the NoKard brand panel beside the form (above it on a phone). */
import type { ReactNode } from "react";
import mark from "./nokard-mark.svg";

const POINTS = [
  { title: "Cards and contacts", text: "Every scan and the people behind it.", icon: "M3 5h18v14H3zM7 10h4M7 14h6M15 10h2" },
  { title: "Reports and usage", text: "Activity, AI costs and plans at a glance.", icon: "M3 3v18h18M7 15l4-4 3 3 6-6M15 8h5v5" },
  { title: "Protected sign-in", text: "Bot checks, attempt limits and two-step login.", icon: "M12 2l8 3v6c0 5-3.4 9.3-8 11-4.6-1.7-8-6-8-11V5zM9 12l2 2 4-4" },
];

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-brand">
        <div className="brand">
          <span className="logo">
            <img src={mark.src} alt="" width={26} height={26} />
          </span>
          NoKard
        </div>
        <div className="auth-pitch">
          <p className="auth-headline">Your business network, managed in one place.</p>
          <ul>
            {POINTS.map((p) => (
              <li key={p.title}>
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d={p.icon} />
                </svg>
                <span>
                  <strong>{p.title}</strong>
                  {p.text}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="auth-foot">Admin panel</p>
      </aside>
      <main className="auth-main">
        <div className="auth-box">{children}</div>
      </main>
    </div>
  );
}
