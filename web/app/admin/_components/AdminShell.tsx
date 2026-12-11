"use client";

/**
 * The admin panel frame: login screen (AuthScreen) until someone who may use the panel is signed in (an admin, or a user with a
 * role), then a sidebar (Dashboard, Users, Cards, AI usage, Live map, Email, Plans, Roles, Settings) beside the current
 * page. Each link, and the page behind it, needs a permission (lib/permissions.ts): only what the role allows is shown.
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type Permission, canAny, hasPanel } from "@/lib/permissions";
import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, useCallback, useEffect, useState } from "react";
import { AdminCtx, Expired, type Me, PORTAL_TOKEN_KEY, adoptLogin, api, readToken, saveToken, setLoginFrom } from "./client";
import { type AuthFeature, AuthScreen } from "./AuthScreen";
import mark from "./nokard-mark.svg";

/** Outline icons (24×24, drawn with a 1.8 px line). */
const ICONS = {
  dashboard: "M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  cards: "M3 5h18v14H3zM7 10h4M7 14h6M15 10h2",
  ai: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  map: "M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12zM12 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  mail: "M3 5h18v14H3zM3 7l9 6 9-6",
  template: "M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6",
  send: "M22 2L11 13M22 2l-7 20-4-9-9-4z",
  route: "M6 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 17V9a4 4 0 0 1 4-4h6M18 7v8a4 4 0 0 1-4 4H8",
  logs: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  plans: "M2 5h20v14H2zM2 10h20M6 15h4",
  roles: "M12 2l8 3v6c0 5-3.5 9.3-8 11-4.5-1.7-8-6-8-11V5zM9 12l2 2 4-4",
  settings:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
};

/** `perm`: the page (and every page under it) opens with any of these permissions. */
type NavLink = { href: string; label: string; icon: string; perm: Permission[]; exact?: boolean; also?: string };
type NavGroup = { label: string; icon: string; base: string; children: NavLink[] };

const NAV: (NavLink | NavGroup)[] = [
  { href: "/admin", label: "Dashboard", icon: ICONS.dashboard, perm: ["dashboard.view"], exact: true },
  { href: "/admin/users", label: "Users", icon: ICONS.users, perm: ["users.view"] },
  { href: "/admin/cards", label: "Cards", icon: ICONS.cards, perm: ["cards.view"] },
  { href: "/admin/ai", label: "AI usage", icon: ICONS.ai, perm: ["ai.view"] },
  { href: "/admin/network", label: "Live map", icon: ICONS.map, perm: ["network.view"] },
  {
    label: "Email",
    icon: ICONS.mail,
    base: "/admin/email",
    children: [
      { href: "/admin/email", label: "Templates", icon: ICONS.template, perm: ["email.manage"], exact: true, also: "/admin/email/templates" },
      { href: "/admin/email/accounts", label: "Mail accounts", icon: ICONS.send, perm: ["email.manage"] },
      { href: "/admin/email/routing", label: "Routing", icon: ICONS.route, perm: ["email.manage"] },
      { href: "/admin/email/logs", label: "Logs", icon: ICONS.logs, perm: ["email.logs"] },
    ],
  },
  { href: "/admin/plans", label: "Plans", icon: ICONS.plans, perm: ["plans.manage"] },
  { href: "/admin/roles", label: "Roles", icon: ICONS.roles, perm: ["roles.manage"] },
  { href: "/admin/settings", label: "Settings", icon: ICONS.settings, perm: ["settings.manage"] },
];

const LINKS: NavLink[] = NAV.flatMap((item) => ("href" in item ? [item] : item.children));

/** The panel pages this person may open (the user portal lists them too), e.g. "Email: Logs" for a page in a group. */
export function panelPages(me: { admin?: boolean; permissions?: readonly string[] }): { href: string; label: string; icon: string }[] {
  return NAV.flatMap((item) =>
    "href" in item
      ? canAny(me, item.perm)
        ? [{ href: item.href, label: item.label, icon: item.icon }]
        : []
      : item.children.filter((c) => canAny(me, c.perm)).map((c) => ({ href: c.href, label: `${item.label}: ${c.label}`, icon: c.icon })),
  );
}

const pagesCount = (me: Me) => panelPages(me).length;

const isOn = (l: NavLink, path: string) =>
  (l.exact ? path === l.href : path === l.href || path.startsWith(`${l.href}/`)) || (!!l.also && path.startsWith(l.also));

/** The sidebar link a page belongs to (a user's page belongs to Users), if any. */
const linkFor = (path: string) => LINKS.find((l) => isOn(l, path));

/** The first page this person may open (where /admin sends someone who can't see the dashboard). */
const firstPage = (me: Me) => LINKS.find((l) => canAny(me, l.perm))?.href ?? null;
function Icon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

/**
 * The sidebar's links, only those the role allows; a group (Email) opens to show its pages, and is open while one of
 * them is shown.
 */
function SideNav({ me }: { me: Me }) {
  const pathname = usePathname();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const allowed = (l: NavLink) => canAny(me, l.perm);
  const items = NAV.flatMap((item): (NavLink | NavGroup)[] => {
    if ("href" in item) return allowed(item) ? [item] : [];
    const children = item.children.filter(allowed);
    return children.length ? [{ ...item, children }] : [];
  });
  return (
    <nav aria-label="Admin">
      {items.map((item) => {
        if ("href" in item) {
          const on = isOn(item, pathname);
          return (
            <Link key={item.href} href={item.href} className={on ? "nav-item active" : "nav-item"} aria-current={on ? "page" : undefined}>
              <Icon d={item.icon} />
              {item.label}
            </Link>
          );
        }
        const inside = pathname === item.base || pathname.startsWith(`${item.base}/`);
        const expanded = open[item.label] ?? inside;
        const id = `nav-${item.label.toLowerCase()}`;
        return (
          <div key={item.label} className="nav-group">
            <button
              type="button"
              className={inside ? "nav-item nav-parent inside" : "nav-item nav-parent"}
              aria-expanded={expanded}
              aria-controls={id}
              onClick={() => setOpen((o) => ({ ...o, [item.label]: !expanded }))}
            >
              <Icon d={item.icon} />
              <span>{item.label}</span>
              <svg className="chev" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
            {expanded && (
              <div id={id} className="nav-children">
                {item.children.map((c) => {
                  const on = isOn(c, pathname);
                  return (
                    <Link key={c.href} href={c.href} className={on ? "nav-item nav-child active" : "nav-item nav-child"} aria-current={on ? "page" : undefined}>
                      <Icon d={c.icon} size={17} />
                      {c.label}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

const initials = (me: Me) =>
  (me.name || me.username)
    .split(/[\s._@-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/**
 * On a phone, in place of the sidebar: a slim bar at the top (logo; your initials open a menu with every page, My
 * email and Log out) and tabs at the bottom for the pages the role allows (the first four and "More" when there are
 * more than five).
 */
function PhoneBars({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  const pages = panelPages(me);
  const tabs = pages.length > 5 ? pages.slice(0, 4) : pages;
  const more = pages.length > tabs.length;
  const onPage = (href: string) => {
    const l = LINKS.find((x) => x.href === href);
    return !!l && isOn(l, pathname);
  };
  const menuHasPage = more && pages.slice(4).some((p) => onPage(p.href));
  return (
    <>
      <header className="portal-topbar">
        <div className="brand">
          <span className="logo">
            <img src={mark.src} alt="" width={22} height={22} />
          </span>{" "}
          NoKard
        </div>
        <button className="portal-me" aria-label="Account menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {initials(me)}
        </button>
        {open && (
          <>
            <div className="portal-menu-backdrop" onClick={() => setOpen(false)} />
            <div className="portal-menu" role="menu">
              <div className="portal-menu-who">
                <strong>{me.name || me.username}</strong>
                <small>{me.admin ? "Admin" : (me.role ?? "Your role")}</small>
              </div>
              <div className="portal-menu-section">
                {pages.map((p) => (
                  <Link key={p.href} href={p.href} role="menuitem" className={onPage(p.href) ? "on" : undefined}>
                    <Icon d={p.icon} size={18} />
                    {p.label}
                  </Link>
                ))}
              </div>
              <div className="portal-menu-section">
                <Link href="/portal" role="menuitem">
                  <Icon d={ICONS.mail} size={18} />
                  My email
                </Link>
              </div>
              <button role="menuitem" className="danger-text" onClick={onLogout}>
                Log out
              </button>
            </div>
          </>
        )}
      </header>
      {pages.length > 1 && (
        <nav className="portal-tabbar" aria-label="Admin" style={{ gridTemplateColumns: `repeat(${tabs.length + (more ? 1 : 0)}, 1fr)` }}>
          {tabs.map((p) => {
            const on = onPage(p.href);
            return (
              <Link key={p.href} href={p.href} className={on ? "on" : undefined} aria-current={on ? "page" : undefined}>
                <Icon d={p.icon} />
                <span>{p.label.split(": ").pop()}</span>
              </Link>
            );
          })}
          {more && (
            <button type="button" className={menuHasPage ? "on" : undefined} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              <Icon d="M5 12h.01M12 12h.01M19 12h.01" />
              <span>More</span>
            </button>
          )}
        </nav>
      )}
    </>
  );
}

const SIDEBAR_KEY = "nokard.admin.sidebar";
const SIDEBAR = { min: 200, max: 400, default: 232 };
const clampWidth = (w: number) => Math.min(SIDEBAR.max, Math.max(SIDEBAR.min, Math.round(w)));

/** The sidebar's width: dragged with the handle on its edge (or arrow keys), kept in this browser. */
function useSidebarWidth() {
  const [width, setWidth] = useState(SIDEBAR.default);
  useEffect(() => {
    const saved = Number(localStorage.getItem(SIDEBAR_KEY));
    if (saved) setWidth(clampWidth(saved));
  }, []);
  const save = useCallback((w: number) => {
    const c = clampWidth(w);
    setWidth(c);
    try {
      localStorage.setItem(SIDEBAR_KEY, String(c));
    } catch {}
  }, []);
  return [width, save] as const;
}

/** The drag handle on the sidebar's right edge. Double-click puts the width back. */
function SidebarResizer({ width, onResize }: { width: number; onResize: (w: number) => void }) {
  const [dragging, setDragging] = useState(false);

  function down(e: PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (dragging) onResize(e.clientX);
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    setDragging(false);
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.shiftKey ? 40 : 16;
    if (e.key === "ArrowLeft") onResize(width - step);
    else if (e.key === "ArrowRight") onResize(width + step);
    else if (e.key === "Home") onResize(SIDEBAR.min);
    else if (e.key === "End") onResize(SIDEBAR.max);
    else return;
    e.preventDefault();
  }

  // While dragging, the whole page shows the resize cursor and text isn't selected.
  useEffect(() => {
    if (!dragging) return;
    document.body.classList.add("resizing");
    return () => document.body.classList.remove("resizing");
  }, [dragging]);

  return (
    <div
      className={dragging ? "sidebar-resizer dragging" : "sidebar-resizer"}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={SIDEBAR.min}
      aria-valuemax={SIDEBAR.max}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={() => onResize(SIDEBAR.default)}
      onKeyDown={key}
    >
      <span className="grip" aria-hidden="true" />
    </div>
  );
}

export default function AdminShell({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [sidebarWidth, setSidebarWidth] = useSidebarWidth();
  const [checking, setChecking] = useState(true);
  const [loginError, setLoginError] = useState<string | null>(null);

  const logout = useCallback((message?: string) => {
    saveToken(null);
    setMe(null);
    setLoginError(message ?? null);
  }, []);

  useEffect(() => {
    (async () => {
      setLoginFrom("admin");
      // Came from the user portal: its login works here too (only if the account may use the panel).
      adoptLogin(PORTAL_TOKEN_KEY);
      if (!readToken()) return setChecking(false);
      try {
        const m = await api<Me>("GET", "/me");
        if (hasPanel(m)) setMe(m);
        else logout("This account doesn't have access to the admin panel.");
      } catch (e) {
        logout(e instanceof Expired ? e.message : undefined);
      } finally {
        setChecking(false);
      }
    })();
  }, [logout]);

  if (checking) return <p className="center">Loading…</p>;

  if (!me) return <Login error={loginError} onLogin={setMe} onError={setLoginError} />;

  return (
    <AdminCtx.Provider value={{ me, onExpired: logout }}>
      <div className={pagesCount(me) > 1 ? "shell portal-shell admin-shell" : "shell portal-shell admin-shell no-tabs"} style={{ "--sidebar-w": `${sidebarWidth}px` } as CSSProperties}>
        <PhoneBars me={me} onLogout={() => logout()} />
        <aside className="sidebar">
          <div className="brand">
            <span className="logo"><img src={mark.src} alt="" width={22} height={22} /></span> NoKard
          </div>
          <SideNav me={me} />
          <Link href="/portal" className="nav-item portal-admin-link">
            <Icon d={ICONS.mail} />
            My email
          </Link>
          <div className="sidebar-foot">
            <span>
              {me.name || me.username}
              <span className={me.admin ? "badge admin" : "badge staff"}>{(me.role ?? "Staff").toUpperCase()}</span>
            </span>
            <button className="link" onClick={() => logout()}>
              Log out
            </button>
          </div>
        </aside>
        <SidebarResizer width={sidebarWidth} onResize={setSidebarWidth} />
        <main className="content">
          <PageGuard me={me}>{children}</PageGuard>
        </main>
      </div>
    </AdminCtx.Provider>
  );
}

const FEATURES: AuthFeature[] = [
  { icon: ICONS.dashboard, title: "Live numbers", text: "Users, scans, AI usage and revenue from every phone." },
  { icon: ICONS.roles, title: "Users and roles", text: "Give each person exactly the access they need." },
  { icon: ICONS.mail, title: "Plans and email", text: "Payments, GST invoices and the emails NoKard sends." },
];

/** A small picture of the dashboard: a week of scans, two totals, and a plan just bought. */
function DashboardPreview() {
  const week = [38, 52, 44, 70, 61, 86, 74];
  return (
    <>
      <div className="auth-dash">
        <div className="auth-dash-head">
          <strong>Scans this week</strong>
          <span className="auth-dash-up">+18%</span>
        </div>
        <div className="auth-dash-bars">
          {week.map((v, i) => (
            <span key={i} style={{ height: `${v}%` }} className={i === 5 ? "on" : undefined} />
          ))}
        </div>
        <div className="auth-dash-tiles">
          <div>
            <small>Active users</small>
            <strong>1,284</strong>
          </div>
          <div>
            <small>Cards saved</small>
            <strong>9,620</strong>
          </div>
        </div>
      </div>
      <div className="auth-click">
        <span className="auth-click-dot" />
        <div>
          <strong>Riya bought the Pro plan</strong>
          <small>Just now · ₹4,718 incl. GST</small>
        </div>
      </div>
    </>
  );
}

function Login({ error, onLogin, onError }: { error: string | null; onLogin: (m: Me) => void; onError: (e: string | null) => void }) {
  /** Both ways of signing in end the same: only an admin or someone with a role gets in. */
  const signIn = async (path: string, body: unknown) => {
    const r = await api<{ token: string; user: Me }>("POST", path, body);
    if (!hasPanel(r.user)) throw new Error("This account doesn't have access to the admin panel. Ask an admin to give it a role.");
    saveToken(r.token);
    onLogin(r.user);
  };
  return (
    <AuthScreen
      eyebrow="Admin panel"
      headline="Run NoKard from one place."
      pitch="Users, plans, email and roles, with live numbers from every phone."
      features={FEATURES}
      preview={<DashboardPreview />}
      title="Welcome back"
      subtitle="Log in with your admin account, or an account with a role."
      error={error}
      onError={onError}
      onPassword={(username, password) => signIn("/login", { username, password })}
      onGoogle={(idToken) => signIn("/auth/google", { idToken })}
      notes={
        <>
          <p className="auth-note">No access yet? Ask an admin to give your account a role on the Users page.</p>
          <p className="auth-note">
            Looking for your own email templates? <a href="/portal">Open your NoKard portal</a>.
          </p>
        </>
      }
    />
  );
}

/**
 * Shows the page only if the role allows it (the API checks again on every request). Someone who can't see the
 * dashboard is sent from /admin to the first page they can open.
 */
function PageGuard({ me, children }: { me: Me; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const link = linkFor(pathname);
  const allowed = !link || canAny(me, link.perm);
  const home = firstPage(me);
  const redirect = !allowed && pathname === "/admin" && home && home !== "/admin" ? home : null;
  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);
  if (allowed) return <>{children}</>;
  if (redirect) return <p className="center">Loading…</p>;
  return (
    <section className="card narrow">
      <h1>No access</h1>
      <p className="muted">
        Your role{me.role ? ` (${me.role})` : ""} doesn't include {link?.label ?? "this page"}. Ask an admin if you need it.
      </p>
    </section>
  );
}
