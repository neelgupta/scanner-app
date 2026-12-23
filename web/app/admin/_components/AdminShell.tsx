"use client";

/**
 * The panel frame: login screen until someone is signed in, then a sidebar (Dashboard, Users,
 * Cards, Reports, User activity, AI usage, Live map, Email, Plans, Legal pages, Settings) beside the current page. Each person sees the pages their role
 * allows (lib/permissions.ts); admins see all.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ModuleKey } from "@/lib/permissions";
import { AdminCtx, Expired, type Me, api, can, readToken, saveToken, useAdmin, seesAll } from "./client";
import mark from "./nokard-mark.svg";
import { AuthLayout } from "./AuthLayout";
import { BackupCodes } from "./BackupCodes";
import { OtpInput } from "./OtpInput";

/** Outline icons (24×24, drawn with a 1.8 px line). */
const ICONS = {
  dashboard: "M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z",
  roles: "M12 2l8 3v6c0 5-3.4 9.3-8 11-4.6-1.7-8-6-8-11V5zM9 12l2 2 4-4",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  cards: "M3 5h18v14H3zM7 10h4M7 14h6M15 10h2",
  reports: "M3 3v18h18M7 15l4-4 3 3 6-6M15 8h5v5",
  ai: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  map: "M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12zM12 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  mail: "M3 5h18v14H3zM3 7l9 6 9-6",
  template: "M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6",
  send: "M22 2L11 13M22 2l-7 20-4-9-9-4z",
  route: "M6 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 17V9a4 4 0 0 1 4-4h6M18 7v8a4 4 0 0 1-4 4H8",
  logs: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  plans: "M2 5h20v14H2zM2 10h20M6 15h4",
  activity: "M22 12h-4l-3 9L9 3l-3 9H2",
  legal: "M14 3H6v18h12V7zM14 3v4h4M9 12h6M9 16h6M9 8h2",
  settings:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
};

/**
 * allUsers: only for roles that see everyone's data on that page (shared settings, e.g. email templates); ownOnly:
 * only for roles that see just their own (their own versions of those pages).
 */
type NavLink = {
  href: string;
  label: string;
  icon: string;
  perm?: ModuleKey;
  allUsers?: boolean;
  ownOnly?: boolean;
  exact?: boolean;
  also?: string;
};
/** bases: the addresses of the group's pages (it's open while one is shown). */
type NavGroup = { label: string; icon: string; perm: ModuleKey; bases: string[]; children: NavLink[] };

const NAV: (NavLink | NavGroup)[] = [
  { href: "/admin", label: "Dashboard", icon: ICONS.dashboard, exact: true, perm: "dashboard" },
  { href: "/admin/users", label: "Users", icon: ICONS.users, perm: "users" },
  { href: "/admin/notifications", label: "Notifications", icon: ICONS.send, perm: "users" },
  { href: "/admin/roles", label: "Roles", icon: ICONS.roles, perm: "roles" },
  { href: "/admin/cards", label: "Cards", icon: ICONS.cards, perm: "cards" },
  { href: "/admin/reports", label: "Reports", icon: ICONS.reports, perm: "reports" },
  { href: "/admin/activity", label: "User activity", icon: ICONS.activity, perm: "activity" },
  { href: "/admin/ai", label: "AI usage", icon: ICONS.ai, perm: "ai" },
  { href: "/admin/network", label: "Live map", icon: ICONS.map, perm: "network" },
  {
    label: "Email",
    icon: ICONS.mail,
    perm: "email",
    bases: ["/admin/email", "/admin/my-email"],
    // All users: the system email pages, and My email for their own. Own data: their own email (templates, Gmail,
    // what was sent; as in the mobile app) and the system emails sent to them (Logs).
    children: [
      { href: "/admin/email", label: "Templates", icon: ICONS.template, exact: true, also: "/admin/email/templates", allUsers: true },
      { href: "/admin/email/accounts", label: "Mail accounts", icon: ICONS.send, allUsers: true },
      { href: "/admin/email/routing", label: "Routing", icon: ICONS.route, allUsers: true },
      { href: "/admin/my-email", label: "Templates", icon: ICONS.template, exact: true, ownOnly: true },
      { href: "/admin/my-email/account", label: "Gmail account", icon: ICONS.send, ownOnly: true },
      { href: "/admin/my-email/sent", label: "Logs", icon: ICONS.logs, ownOnly: true },
      { href: "/admin/email/logs", label: "Logs", icon: ICONS.logs, allUsers: true },
      { href: "/admin/my-email", label: "My email", icon: ICONS.send, allUsers: true },
    ],
  },
  { href: "/admin/plans", label: "Plans", icon: ICONS.plans, perm: "plans" },
  { href: "/admin/legal", label: "Legal pages", icon: ICONS.legal, perm: "legal" },
  { href: "/admin/settings", label: "Settings", icon: ICONS.settings, perm: "settings" },
];

const isOn = (l: NavLink, path: string) =>
  (l.exact ? path === l.href : path === l.href || path.startsWith(`${l.href}/`)) || (!!l.also && path.startsWith(l.also));

function Icon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

/** The sidebar's links; a group (Email) opens to show its pages, and is open while one of them is shown. */
function SideNav({ me }: { me: Me }) {
  const pathname = usePathname();
  // Pages a (non-admin) user opens in the web panel show in User activity, as "Web panel: cards" etc.
  useEffect(() => {
    if (me.admin) return;
    const name = `panel_${pathname.replace(/^\/admin\/?/, "").split("/")[0].replace(/-/g, "_") || "dashboard"}`;
    if (!/^[a-z][a-z0-9_]{1,59}$/.test(name)) return;
    api("POST", "/activity", { events: [{ kind: "screen", name }] }).catch(() => {});
  }, [me.admin, pathname]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <nav aria-label="Admin">
      {NAV.filter((item) => !item.perm || can(me, item.perm)).map((item) => {
        if ("href" in item) {
          const on = isOn(item, pathname);
          return (
            <Link key={item.href} href={item.href} className={on ? "nav-item active" : "nav-item"} aria-current={on ? "page" : undefined}>
              <Icon d={item.icon} />
              {item.label}
            </Link>
          );
        }
        const inside = item.bases.some((b) => pathname === b || pathname.startsWith(`${b}/`));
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
                {item.children
                  .filter((c) => (c.allUsers ? seesAll(me, item.perm as "email") : c.ownOnly ? !seesAll(me, item.perm as "email") : true))
                  .map((c) => {
                    const on = isOn(c, pathname);
                    return (
                      <Link key={`${c.href}:${c.label}`} href={c.href} className={on ? "nav-item nav-child active" : "nav-item nav-child"} aria-current={on ? "page" : undefined}>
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
      if (!readToken()) return setChecking(false);
      try {
        const m = await api<Me>("GET", "/me");
        setMe(m);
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
      <AuthLayout>
        <Login error={loginError} onLogin={setMe} onError={setLoginError} />
      </AuthLayout>
    );
  }

  return (
    <AdminCtx.Provider value={{ me, onExpired: logout }}>
      <div className="shell" style={{ "--sidebar-w": `${sidebarWidth}px` } as CSSProperties}>
        <aside className="sidebar">
          <div className="brand">
            <span className="logo"><img src={mark.src} alt="" width={22} height={22} /></span> NoKard
          </div>
          <SideNav me={me} />
          <div className="sidebar-foot">
            <span>
              {me.name || me.username}
              <span className={me.admin ? "badge admin" : "badge staff"}>{me.admin ? "ADMIN" : (me.role?.name ?? "User").toUpperCase()}</span>
            </span>
            <button
              className="link"
              onClick={async () => {
                if (!me.admin) await api("POST", "/activity", { events: [{ kind: "action", name: "logged_out" }] }).catch(() => {});
                logout();
              }}
            >
              Log out
            </button>
          </div>
        </aside>
        <SidebarResizer width={sidebarWidth} onResize={setSidebarWidth} />
        <main className="content">{children}</main>
      </div>
    </AdminCtx.Provider>
  );
}

/** The bits of Google Identity Services ("Sign in with Google") the login uses. */
type GoogleId = {
  initialize(o: { client_id: string; callback: (r: { credential?: string }) => void; ux_mode?: "popup"; auto_select?: boolean }): void;
  renderButton(el: HTMLElement, o: Record<string, unknown>): void;
};
/** Google's pop-up for a one-time code with more access (My email → connect Gmail). */
export type GoogleCodeClient = { requestCode(): void };
type GoogleOAuth = {
  initCodeClient(o: {
    client_id: string;
    scope: string;
    ux_mode: "popup";
    select_account?: boolean;
    callback: (r: { code?: string; error?: string; scope?: string }) => void;
    error_callback?: (e: { type?: string; message?: string }) => void;
  }): GoogleCodeClient;
};
declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleId; oauth2?: GoogleOAuth } };
  }
}

const GSI_SRC = "https://accounts.google.com/gsi/client";

/** Loads Google's sign-in script once; then its OAuth part (code pop-up). */
export async function loadGoogleOAuth(): Promise<GoogleOAuth> {
  await loadGsi();
  const o = window.google?.accounts?.oauth2;
  if (!o) throw new Error("Google sign-in didn't load.");
  return o;
}

/** Loads Google's sign-in script once. */
function loadGsi(): Promise<GoogleId> {
  return new Promise((resolve, reject) => {
    const ready = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error("Google sign-in didn't load.")));
    if (window.google?.accounts?.id) return ready();
    let el = document.querySelector<HTMLScriptElement>(`script[src="${GSI_SRC}"]`);
    if (!el) {
      el = document.createElement("script");
      el.src = GSI_SRC;
      el.async = true;
      document.head.appendChild(el);
    }
    el.addEventListener("load", ready, { once: true });
    el.addEventListener("error", () => reject(new Error("Couldn't reach Google. Check the connection.")), { once: true });
  });
}

const EYE_ICONS = {
  show: "M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  hide: "M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24M1 1l22 22",
};


const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

type Turnstile = {
  render(el: HTMLElement, o: Record<string, unknown>): string;
  reset(id: string): void;
  remove(id: string): void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

/** Loads Cloudflare's bot-check script once. */
function loadTurnstile(): Promise<Turnstile> {
  return new Promise((resolve, reject) => {
    const failed = () => reject(new Error("The security check didn't load. Check the connection and reload."));
    const ready = () => (window.turnstile ? resolve(window.turnstile) : failed());
    if (window.turnstile) return ready();
    let el = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE_SRC}"]`);
    if (!el) {
      el = document.createElement("script");
      el.src = TURNSTILE_SRC;
      el.async = true;
      document.head.appendChild(el);
    }
    el.addEventListener("load", ready, { once: true });
    el.addEventListener("error", failed, { once: true });
  });
}

/** The panel login's answer: signed in, or (admins) the second step still to do. */
type LoginAnswer = { token: string; backupCodes?: string[] } | SecondStep;
type SecondStep = { step: "code" | "setup"; ticket: string; qr?: string; secret?: string };

/**
 * The login: username or email + password, or "Continue with Google". Admins and staff then enter a code from an authenticator
 * app (setting it up the first time). Admins see everyone's data; everyone else only their own.
 */
function Login({ error, onLogin, onError }: { error: string | null; onLogin: (m: Me) => void; onError: (e: string | null) => void }) {
  const [second, setSecond] = useState<SecondStep | null>(null);
  const [saved, setSaved] = useState<{ token: string; codes: string[] } | null>(null);

  // The login answer has no permissions: ask /me for the role and what it allows.
  const finish = useCallback(
    async (token: string) => {
      saveToken(token);
      onError(null);
      onLogin(await api<Me>("GET", "/me"));
    },
    [onError, onLogin],
  );

  const answered = useCallback(
    async (r: LoginAnswer) => {
      onError(null);
      if ("step" in r) return setSecond(r);
      if (r.backupCodes) return setSaved({ token: r.token, codes: r.backupCodes });
      await finish(r.token);
    },
    [finish, onError],
  );

  if (saved)
    return (
      <section>
        <h1>Two-step login is on</h1>
        <BackupCodes codes={saved.codes} onDone={() => finish(saved.token).catch((e) => onError((e as Error).message))} />
        {error && <p className="auth-error" role="alert">{error}</p>}
      </section>
    );
  if (second)
    return (
      <CodeStep
        second={second}
        error={error}
        onError={onError}
        onAnswer={answered}
        onBack={() => {
          onError(null);
          setSecond(null);
        }}
      />
    );
  return <PasswordStep error={error} onError={onError} onAnswer={answered} />;
}

function CodeStep({
  second,
  error,
  onError,
  onAnswer,
  onBack,
}: {
  second: SecondStep;
  error: string | null;
  onError: (e: string | null) => void;
  onAnswer: (r: LoginAnswer) => Promise<void>;
  onBack: () => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [backup, setBackup] = useState(false);
  const [copied, setCopied] = useState(false);
  const setup = second.step === "setup";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (code.trim().length < 6) return onError("Enter the 6-digit code.");
    setBusy(true);
    onError(null);
    try {
      await onAnswer(await api<LoginAnswer>("POST", "/admin/api/login/verify", { ticket: second.ticket, code: code.trim() }));
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const codeForm = (
    <form onSubmit={submit} noValidate>
      {backup ? (
        <label>
          Backup code
          <input name="code" autoCapitalize="none" spellCheck={false} autoFocus maxLength={30} placeholder="xxxx-xxxx-xx" value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
      ) : (
        <label>
          <span className="sr-only">6-digit code</span>
          <OtpInput value={code} onChange={setCode} />
        </label>
      )}
      {error && <p className="auth-error" role="alert">{error}</p>}
      <button className="primary login-submit" type="submit" disabled={busy}>
        {busy ? "Checking…" : setup ? "Turn on and log in" : "Verify and log in"}
      </button>
    </form>
  );

  return (
    <section>
      <span className="auth-step">Step 2 of 2</span>
      {setup ? (
        <>
          <h1>Set up two-step login</h1>
          <p className="muted">Your account needs a code from your phone as well as the password. You set this up once.</p>
          <ol className="setup-steps">
            <li>
              <h2>Get an authenticator app</h2>
              <p className="muted">Google Authenticator, Microsoft Authenticator or Authy.</p>
            </li>
            <li>
              <h2>Scan this QR code with it</h2>
              <img className="totp-qr" src={second.qr} alt="QR code for your authenticator app" width={196} height={196} />
              <details className="totp-manual">
                <summary>Can&apos;t scan it? Enter a key instead</summary>
                <code>{second.secret?.match(/.{1,4}/g)?.join(" ")}</code>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(second.secret ?? "").then(() => setCopied(true), () => {})}
                >
                  {copied ? "Copied" : "Copy key"}
                </button>
              </details>
            </li>
            <li>
              <h2>Enter the 6-digit code it shows</h2>
              {codeForm}
            </li>
          </ol>
        </>
      ) : (
        <>
          <h1>Enter your code</h1>
          <p className="muted">{backup ? "Type one of the backup codes you saved." : "Open your authenticator app and type the 6 digits it shows for NoKard."}</p>
          {codeForm}
        </>
      )}
      <div className="auth-links">
        <button type="button" className="link" onClick={onBack}>
          ← Back to login
        </button>
        {!setup && (
          <button
            type="button"
            className="link"
            onClick={() => {
              setBackup((v) => !v);
              setCode("");
              onError(null);
            }}
          >
            {backup ? "Use the app's code" : "Use a backup code"}
          </button>
        )}
      </div>
    </section>
  );
}

/** The first step: username or email and password, or Google. */
function PasswordStep({
  error,
  onError,
  onAnswer,
}: {
  error: string | null;
  onError: (e: string | null) => void;
  onAnswer: (r: LoginAnswer) => Promise<void>;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState<"loading" | "ready" | "busy" | "off">("loading");
  const googleBox = useRef<HTMLDivElement>(null);

  const captchaBox = useRef<HTMLDivElement>(null);
  /** The bot check, when it's set up: its key, and the answer to send with the password (each is good for one try). */
  const [siteKey, setSiteKey] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState("");
  const widget = useRef<string | null>(null);

  useEffect(() => {
    api<{ turnstileSiteKey: string | null }>("GET", "/admin/api/login").then(
      (r) => setSiteKey(r.turnstileSiteKey),
      (e) => onError((e as Error).message),
    );
  }, [onError]);

  useEffect(() => {
    if (!siteKey) return;
    let gone = false;
    loadTurnstile().then(
      (t) => {
        if (gone || !captchaBox.current) return;
        widget.current = t.render(captchaBox.current, {
          sitekey: siteKey,
          callback: (token: string) => setCaptcha(token),
          "expired-callback": () => setCaptcha(""),
          "error-callback": () => setCaptcha(""),
        });
      },
      (e) => onError((e as Error).message),
    );
    return () => {
      gone = true;
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, [siteKey, onError]);

  // Google's button: shown only when the server has a Google web client ID.
  useEffect(() => {
    let gone = false;
    (async () => {
      try {
        const { clientId } = await api<{ clientId: string | null }>("GET", "/auth/google");
        if (!clientId) return setGoogle("off");
        const gsi = await loadGsi();
        if (gone || !googleBox.current) return;
        gsi.initialize({
          client_id: clientId,
          ux_mode: "popup",
          auto_select: false,
          callback: async ({ credential }) => {
            if (!credential) return onError("Google sign-in was cancelled.");
            setGoogle("busy");
            onError(null);
            try {
              await onAnswer(await api<LoginAnswer>("POST", "/admin/api/login", { idToken: credential }));
            } catch (err) {
              onError((err as Error).message);
            } finally {
              setGoogle("ready");
            }
          },
        });
        const width = Math.min(400, Math.max(220, Math.round(googleBox.current.getBoundingClientRect().width)));
        gsi.renderButton(googleBox.current, { theme: "outline", size: "large", shape: "rectangular", text: "continue_with", logo_alignment: "center", width });
        setGoogle("ready");
      } catch {
        if (!gone) setGoogle("off");
      }
    })();
    return () => {
      gone = true;
    };
  }, [onAnswer, onError]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) return onError("Enter your username (or email) and password.");
    if (siteKey && !captcha) return onError("Wait for the security check to finish, then try again.");
    setBusy(true);
    onError(null);
    try {
      const r = await api<LoginAnswer>("POST", "/admin/api/login", { username, password, captcha: captcha || undefined });
      setPassword("");
      await onAnswer(r);
    } catch (err) {
      onError((err as Error).message);
      setCaptcha("");
      if (widget.current) window.turnstile?.reset(widget.current);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h1>Welcome back</h1>
      <p className="muted">Log in with your NoKard account.</p>
      <form onSubmit={submit} autoComplete="on" noValidate>
        <label>
          Username or email
          <input
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            placeholder="you@company.com"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </label>
        <label>
          Password
          <span className="pw-field">
            <input
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              className="pw-eye"
              title={showPassword ? "Hide password" : "Show password"}
              aria-label={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword((v) => !v)}
            >
              <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={showPassword ? EYE_ICONS.hide : EYE_ICONS.show} />
              </svg>
            </button>
          </span>
        </label>
        {siteKey && <div ref={captchaBox} className="captcha" />}
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="primary login-submit" type="submit" disabled={busy || google === "busy"}>
          {busy ? "Logging in…" : "Log in"}
        </button>
      </form>

      {google !== "off" && (
        <>
          <div className="login-or"><span>or</span></div>
          <div className="login-google">
            <div ref={googleBox} className="login-google-btn" hidden={google === "busy"} />
            {google === "busy" && <p className="muted">Signing in with Google…</p>}
          </div>
        </>
      )}

      <p className="login-legal">
        By continuing, you agree to our{" "}
        <a href="/terms" target="_blank" rel="noopener">
          Terms &amp; Conditions
        </a>{" "}
        and{" "}
        <a href="/privacy" target="_blank" rel="noopener">
          Privacy Policy
        </a>
        .
      </p>
    </section>
  );
}

/** A page shown only to those whose role allows it (admins always); others see a short note. */
export function Allowed({ module, allUsers, children }: { module: ModuleKey; allUsers?: boolean; children: ReactNode }) {
  const { me } = useAdmin();
  if (can(me, module) && (!allUsers || seesAll(me, module as "email"))) return <>{children}</>;
  return (
    <section className="card narrow">
      <h1>No access</h1>
      <p className="muted">Your role doesn&apos;t include this page. Ask an admin if you need it.</p>
    </section>
  );
}
