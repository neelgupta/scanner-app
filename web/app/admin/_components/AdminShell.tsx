"use client";

/**
 * The admin panel frame: login screen until an admin or staff member is signed in, then a sidebar (Dashboard, Users,
 * Cards, AI usage, Live map, Plans) beside the current page. Staff don't get Live map or Plans (payments, settings and API keys).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from "react";
import { AdminCtx, Expired, type Me, api, readToken, saveToken, useAdmin } from "./client";
import mark from "./nokard-mark.svg";

const NAV = [
  { href: "/admin", label: "Dashboard", icon: "M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z" },
  {
    href: "/admin/users",
    label: "Users",
    icon: "M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5s-3 1.34-3 3 1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5C15 14.17 10.33 13 8 13zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z",
  },
  {
    href: "/admin/cards",
    label: "Cards",
    icon: "M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zM8 7.5c1.1 0 2 .9 2 2s-.9 2-2 2-2-.9-2-2 .9-2 2-2zM12 16.5H4v-.75C4 14.1 6.67 13.25 8 13.25s4 .85 4 2.5v.75zM20 15h-6v-1.5h6V15zm0-3h-6v-1.5h6V12zm0-3h-6V7.5h6V9z",
  },
  {
    href: "/admin/ai",
    label: "AI usage",
    icon: "M19 9l1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25L19 9zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12l-5.5-2.5zM19 15l-1.25 2.75L15 19l2.75 1.25L19 23l1.25-2.75L23 19l-2.75-1.25L19 15z",
  },
  {
    href: "/admin/network",
    label: "Live map",
    adminOnly: true,
    icon: "M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z",
  },
  {
    href: "/admin/plans",
    label: "Plans",
    adminOnly: true,
    icon: "M20 4H4c-1.11 0-1.99.89-1.99 2L2 18c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V6c0-1.11-.89-2-2-2zm0 14H4v-6h16v6zm0-10H4V6h16v2z",
  },
];

export default function AdminShell({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [checking, setChecking] = useState(true);
  const [loginError, setLoginError] = useState<string | null>(null);
  const pathname = usePathname();

  const logout = useCallback((message?: string) => {
    saveToken(null);
    setMe(null);
    setLoginError(message ?? null);
  }, []);

  useEffect(() => {
    (async () => {
      if (!readToken()) return setChecking(false);
      try {
        const m = await api<Me>("GET", "/me");
        if (m.admin || m.staff) setMe(m);
        else logout("This account doesn't have access to the admin panel.");
      } catch (e) {
        logout(e instanceof Expired ? e.message : undefined);
      } finally {
        setChecking(false);
      }
    })();
  }, [logout]);

  if (checking) return <p className="center">Loading…</p>;

  if (!me) {
    return (
      <>
        <header className="bar">
          <div className="brand">
            <span className="logo"><img src={mark.src} alt="" width={22} height={22} /></span> NoKard
          </div>
        </header>
        <main>
          <Login error={loginError} onLogin={setMe} onError={setLoginError} />
        </main>
      </>
    );
  }

  return (
    <AdminCtx.Provider value={{ me, onExpired: logout }}>
      <div className="shell">
        <aside className="sidebar">
          <div className="brand">
            <span className="logo"><img src={mark.src} alt="" width={22} height={22} /></span> NoKard
          </div>
          <nav aria-label="Admin">
            {NAV.filter((item) => me.admin || !item.adminOnly).map((item) => {
              const active = item.href === "/admin" ? pathname === "/admin" : pathname.startsWith(item.href);
              return (
                <Link key={item.href} href={item.href} className={active ? "nav-item active" : "nav-item"} aria-current={active ? "page" : undefined}>
                  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                    <path d={item.icon} fill="currentColor" />
                  </svg>
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="sidebar-foot">
            <span>
              {me.name || me.username}
              {!me.admin && <span className="badge staff">STAFF</span>}
            </span>
            <button className="link" onClick={() => logout()}>
              Log out
            </button>
          </div>
        </aside>
        <main className="content">{children}</main>
      </div>
    </AdminCtx.Provider>
  );
}

function Login({ error, onLogin, onError }: { error: string | null; onLogin: (m: Me) => void; onError: (e: string | null) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ token: string; user: Me }>("POST", "/login", { username, password });
      if (!r.user.admin && !r.user.staff)
        return onError("This account doesn't have access to the admin panel. Ask an admin to make it staff.");
      saveToken(r.token);
      setPassword("");
      onError(null);
      onLogin(r.user);
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card narrow">
      <h1>Admin login</h1>
      <p className="muted">Use an admin or staff username and password.</p>
      <form onSubmit={submit} autoComplete="on">
        <label>
          Username
          <input name="username" autoComplete="username" required autoFocus value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" type="submit" disabled={busy}>
          Log in
        </button>
      </form>
    </section>
  );
}

/** A page only admins can open (staff see a short note instead). */
export function AdminOnly({ children }: { children: ReactNode }) {
  const { me } = useAdmin();
  if (me.admin) return <>{children}</>;
  return (
    <section className="card narrow">
      <h1>Admins only</h1>
      <p className="muted">Plans, payments and settings can only be opened by an admin.</p>
    </section>
  );
}
