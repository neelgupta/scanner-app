"use client";

/**
 * The user portal frame: a login screen (any app user: Continue with Google, or username or email and password) until signed in, then a
 * sidebar (their own Dashboard and Cards; email: Templates, Sent emails, Clicks, Email account) beside the current page. Someone with a role (or an admin)
 * also sees the admin panel pages their role allows, and goes there without logging in again.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, type ReactNode, useCallback, useEffect, useState } from "react";
import { hasPanel } from "@/lib/permissions";
import { AuthScreen } from "../../admin/_components/AuthScreen";
import mark from "../../admin/_components/nokard-mark.svg";
import { panelPages } from "../../admin/_components/AdminShell";
import { setLoginFrom } from "../../admin/_components/client";
import { ADMIN_TOKEN_KEY, Expired, PortalCtx, type PortalMe, adoptLogin, api, readToken, saveToken } from "./client";

/** short: the label in the phone's bottom tab bar; tab: false keeps it to the menu there. section: a heading above it in the sidebar. */
type PortalLink = { href: string; label: string; short: string; icon: string; exact?: boolean; tab?: false; section?: string };
const NAV: PortalLink[] = [
  { href: "/portal/dashboard", label: "Dashboard", short: "Home", icon: "M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z" },
  { href: "/portal/cards", label: "Your cards", short: "Cards", icon: "M3 5h18v14H3zM7 10h4M7 14h6M15 10h2" },
  { href: "/portal", label: "Templates", short: "Templates", icon: "M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6", exact: true, section: "Email" },
  { href: "/portal/sent", label: "Sent emails", short: "Sent", icon: "M22 2L11 13M22 2l-7 20-4-9-9-4z" },
  { href: "/portal/clicks", label: "Clicks", short: "Clicks", icon: "M9 3v10.5l2.5-2.5 2 4.5 2-1-2-4.5H17zM4 4l2 2M20 4l-2 2M4 20l2-2" },
  { href: "/portal/account", label: "Email account", short: "Account", icon: "M3 5h18v14H3zM3 7l9 6 9-6", tab: false },
];
const TABS = NAV.filter((l) => l.tab !== false);

const isOn = (l: PortalLink, path: string) => (l.exact ? path === l.href : path === l.href || path.startsWith(`${l.href}/`));

const initials = (me: PortalMe) =>
  (me.name || me.username)
    .split(/[\s._@-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/**
 * On a phone: a slim bar at the top (logo; your initials open a small menu with your name, the admin panel and
 * Log out) and tabs at the bottom, like an app. Hidden on wider screens, which have the sidebar.
 */
function PhoneBars({ me, pathname, onLogout }: { me: PortalMe; pathname: string; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const pages = panelPages(me);
  useEffect(() => setOpen(false), [pathname]);
  return (
    <>
      <header className="portal-topbar">
        <Brand />
        <button className="portal-me" aria-label="Account menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {initials(me)}
        </button>
        {open && (
          <>
            <div className="portal-menu-backdrop" onClick={() => setOpen(false)} />
            <div className="portal-menu" role="menu">
              <div className="portal-menu-who">
                <strong>{me.name || me.username}</strong>
                <small>{me.email ?? `@${me.username}`}</small>
              </div>
              <div className="portal-menu-section">
                {NAV.filter((l) => l.tab === false).map((l) => (
                  <Link key={l.href} href={l.href} role="menuitem" className={isOn(l, pathname) ? "on" : undefined}>
                    <Icon d={l.icon} />
                    {l.label}
                  </Link>
                ))}
              </div>
              {pages.length > 0 && (
                <div className="portal-menu-section">
                  <small>{me.admin ? "Admin" : "Your role"}</small>
                  {pages.map((p) => (
                    <Link key={p.href} href={p.href} role="menuitem">
                      <Icon d={p.icon} />
                      {p.label}
                    </Link>
                  ))}
                </div>
              )}
              <button role="menuitem" className="danger-text" onClick={onLogout}>
                Log out
              </button>
            </div>
          </>
        )}
      </header>
      <nav className="portal-tabbar" aria-label="Portal" style={{ gridTemplateColumns: `repeat(${TABS.length}, 1fr)` }}>
        {TABS.map((l) => {
          const on = isOn(l, pathname);
          return (
            <Link key={l.href} href={l.href} className={on ? "on" : undefined} aria-current={on ? "page" : undefined}>
              <Icon d={l.icon} />
              <span>{l.short}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width={20} height={20} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

const Brand = () => (
  <div className="brand">
    <span className="logo">
      <img src={mark.src} alt="" width={22} height={22} />
    </span>{" "}
    NoKard
  </div>
);

/**
 * Opened from the app ("Open on the web"): a one-time code after # logs in without typing anything. Taken out of the
 * address straight away, and swapped once per page (React runs start-up code twice while developing).
 */
let fromApp: Promise<{ token: string; user: PortalMe }> | null = null;
function codeLogin(): Promise<{ token: string; user: PortalMe }> | null {
  if (fromApp) return fromApp;
  const code = new URLSearchParams(window.location.hash.slice(1)).get("code");
  if (!code) return null;
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  return (fromApp = (async () => {
    const res = await fetch("/auth/web-code", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
    const data = (await res.json().catch(() => ({}))) as { token?: string; user?: PortalMe; detail?: string };
    if (!res.ok || !data.token || !data.user) throw new Error(data.detail || "This link didn't work. Log in below.");
    return { token: data.token, user: data.user };
  })());
}

export default function PortalShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [me, setMe] = useState<PortalMe | null>(null);
  const [checking, setChecking] = useState(true);
  const [loginError, setLoginError] = useState<string | null>(null);

  const logout = useCallback((message?: string) => {
    saveToken(null);
    setMe(null);
    setLoginError(message ?? null);
  }, []);

  useEffect(() => {
    (async () => {
      // The Dashboard and Cards pages come from the admin panel; they use this portal's login.
      setLoginFrom("portal");
      const fromAppLogin = codeLogin();
      if (fromAppLogin) {
        try {
          const r = await fromAppLogin;
          saveToken(r.token);
          setMe(r.user);
        } catch (e) {
          logout((e as Error).message);
        } finally {
          setChecking(false);
        }
        return;
      }
      // Came from the admin panel: its login works here too.
      adoptLogin(ADMIN_TOKEN_KEY);
      if (!readToken()) return setChecking(false);
      try {
        setMe(await api<PortalMe>("GET", "/me"));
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
    <PortalCtx.Provider value={{ me, onExpired: logout }}>
      <div className="shell portal-shell">
        <PhoneBars me={me} pathname={pathname} onLogout={() => logout()} />
        <aside className="sidebar">
          <Brand />
          <nav aria-label="Portal">
            {NAV.map((l) => {
              const on = isOn(l, pathname);
              return (
                <Fragment key={l.href}>
                  {l.section && <div className="portal-nav-label">{l.section}</div>}
                  <Link href={l.href} className={on ? "nav-item active" : "nav-item"} aria-current={on ? "page" : undefined}>
                    <Icon d={l.icon} />
                    {l.label}
                  </Link>
                </Fragment>
              );
            })}
            {hasPanel(me) && (
              <>
                {/* What the role allows in the admin panel (the same login carries over). */}
                <div className="portal-nav-label">{me.admin ? "Admin" : "Your role"}</div>
                {panelPages(me).map((p) => (
                  <Link key={p.href} href={p.href} className="nav-item">
                    <Icon d={p.icon} />
                    {p.label}
                  </Link>
                ))}
              </>
            )}
          </nav>
          <div className="sidebar-foot">
            <span>{me.name || me.username}</span>
            <button className="link" onClick={() => logout()}>
              Log out
            </button>
          </div>
        </aside>
        <main className="content">{children}</main>
      </div>
    </PortalCtx.Provider>
  );
}

const FEATURES = [
  { icon: "M4 4h16v16H4zM4 9h16M9 9v11", title: "Templates that sync", text: "Edit here or in the app: they're the same templates." },
  { icon: "M3 5h18v14H3zM3 7l9 6 9-6", title: "Your own email", text: "Send from Gmail, Outlook, Zoho or your company mail." },
  { icon: "M9 3v10.5l2.5-2.5 2 4.5 2-1-2-4.5H17z", title: "See who clicked", text: "Every button in your emails tells you who's interested." },
];

/** A small picture of a tracked email: the email with its button, and the click it got. */
function MailPreview() {
  return (
    <>
      <div className="auth-mail">
        <div className="auth-mail-head">
          <span className="auth-avatar">A</span>
          <div>
            <strong>Great meeting you, Asha</strong>
            <small>To asha@brightworks.in · from you</small>
          </div>
        </div>
        <span className="auth-line w90" />
        <span className="auth-line w75" />
        <span className="auth-line w55" />
        <span className="auth-mail-button">Book a call</span>
      </div>
      <div className="auth-click">
        <span className="auth-click-dot" />
        <div>
          <strong>Asha Patel clicked “Book a call”</strong>
          <small>2 min ago · Great meeting you</small>
        </div>
      </div>
    </>
  );
}

function Login({ error, onLogin, onError }: { error: string | null; onLogin: (m: PortalMe) => void; onError: (e: string | null) => void }) {
  // Opened from the app for an account with a password: ?login=<username> fills it in; only the password is asked.
  const [fromApp] = useState(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("login")));
  /** Both ways of signing in end the same: keep the login and open the portal. */
  const signIn = async (path: string, body: unknown) => {
    const r = await api<{ token: string; user: PortalMe }>("POST", path, body);
    saveToken(r.token);
    onLogin(r.user);
  };
  return (
    <AuthScreen
      headline="Follow up with every card you scan."
      pitch="Your email templates, sending account and clicks, the same on your phone and here."
      features={FEATURES}
      preview={<MailPreview />}
      title={fromApp ? "Enter your password" : "Welcome back"}
      subtitle={fromApp ? `To open your NoKard account (${fromApp}) on the web.` : "Log in with the account you use in the NoKard app."}
      initialUsername={fromApp ?? undefined}
      error={error}
      onError={onError}
      onPassword={(username, password) => signIn("/login", { username, password })}
      onGoogle={(idToken) => signIn("/auth/google", { idToken })}
      notes={
        <>
          <p className="auth-note">
            Signed up in the app with Google? Use <strong>Continue with Google</strong>: your account has no password to type.
          </p>
          <p className="auth-note">
            New to NoKard? <a href="/app.apk">Get the Android app</a> and sign up in a minute.
          </p>
        </>
      }
    />
  );
}
