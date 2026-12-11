"use client";

/**
 * The login screen both web logins share (user portal and admin panel): a brand story on the left (headline, what it's
 * for, a small picture) and the form on the right: Continue with Google, then username or email and password. On a
 * narrow screen only the form shows. Each login brings its own words, picture and what happens on sign-in.
 */
import { type FormEvent, type ReactNode, useState } from "react";
import { GoogleButton } from "./GoogleButton";
import mark from "./nokard-mark.svg";

export type AuthFeature = { icon: string; title: string; text: string };

export function AuthIcon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

const EYE = "M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z";
const EYE_OFF =
  "M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A9.8 9.8 0 0 1 12 5c5 0 9 4.5 10 7a13 13 0 0 1-3 4.2M6.6 6.6C4.2 8 2.6 10.2 2 12c1 2.5 5 7 10 7 1.7 0 3.3-.5 4.6-1.3";

function Brand({ small }: { small?: boolean }) {
  return (
    <div className={small ? "auth-brand auth-brand-small" : "auth-brand"}>
      <span className="logo">
        <img src={mark.src} alt="" width={22} height={22} />
      </span>
      NoKard
    </div>
  );
}

export function AuthScreen({
  eyebrow,
  headline,
  pitch,
  features,
  preview,
  title,
  subtitle,
  error,
  onError,
  onPassword,
  onGoogle,
  notes,
  initialUsername,
}: {
  /** A small label above the headline, e.g. "Admin panel". */
  eyebrow?: string;
  headline: string;
  pitch: string;
  features: AuthFeature[];
  /** The picture under the features (decorative). */
  preview: ReactNode;
  title: string;
  subtitle: string;
  error: string | null;
  onError: (e: string | null) => void;
  /** Signs in with a username or email and password; throw to show an error. */
  onPassword: (username: string, password: string) => Promise<void>;
  /** Signs in with Google's ID token; throw to show an error. Leave out for no Google button. */
  onGoogle?: (idToken: string) => Promise<void>;
  notes?: ReactNode;
  /** Filled in already (opened from the app): the password field gets the focus. */
  initialUsername?: string;
}) {
  const [username, setUsername] = useState(initialUsername ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    onError(null);
    try {
      await onPassword(username, password);
      setPassword("");
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <aside className="auth-story">
        <Brand />
        <div className="auth-pitch">
          {eyebrow && <span className="auth-eyebrow">{eyebrow}</span>}
          <h1>{headline}</h1>
          <p>{pitch}</p>
          <ul className="auth-features">
            {features.map((f) => (
              <li key={f.title}>
                <span className="auth-feature-icon">
                  <AuthIcon d={f.icon} />
                </span>
                <span>
                  <strong>{f.title}</strong>
                  {f.text}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="auth-preview" aria-hidden="true">
          {preview}
        </div>
        <p className="auth-foot">© NoKard</p>
      </aside>
      <main className="auth-main">
        <section className="auth-panel">
          <Brand small />
          {eyebrow && <span className="auth-eyebrow auth-eyebrow-small">{eyebrow}</span>}
          <h2 className="auth-title">{title}</h2>
          <p className="auth-sub">{subtitle}</p>
          {onGoogle && <GoogleButton onCredential={onGoogle} onError={onError} />}
          <form onSubmit={submit} autoComplete="on" className="auth-form">
            <label>
              Username or email
              <input
                name="username"
                autoComplete="username"
                required
                autoFocus={!initialUsername}
                placeholder="you@example.com"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </label>
            <label>
              Password
              <span className="auth-password">
                <input
                  name="password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  autoFocus={!!initialUsername}
                  placeholder="Your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button type="button" className="auth-eye" aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} onClick={() => setShow((v) => !v)}>
                  <AuthIcon d={show ? EYE_OFF : EYE} />
                </button>
              </span>
            </label>
            {error && (
              <p className="auth-error" role="alert">
                {error}
              </p>
            )}
            <button className="primary auth-submit" type="submit" disabled={busy}>
              {busy ? "Logging in…" : "Log in"}
            </button>
          </form>
          {notes}
        </section>
      </main>
    </div>
  );
}
