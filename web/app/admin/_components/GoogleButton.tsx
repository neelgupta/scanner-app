"use client";

/**
 * "Continue with Google" on the web logins (user portal and admin panel): Google's own button (Google Identity
 * Services). It gives an ID token for onCredential, which sends it to /auth/google, the same sign-in the app uses, so
 * a Google account already used in the app logs in to the same NoKard account (no password needed). The page's
 * address must be listed under the web client's "Authorized JavaScript origins" in Google Cloud, or Google shows an
 * error instead of the button.
 */
import { useEffect, useRef, useState } from "react";

type Gsi = {
  accounts: {
    id: {
      initialize(o: { client_id: string; callback: (r: { credential?: string }) => void; ux_mode?: string }): void;
      renderButton(el: HTMLElement, o: Record<string, unknown>): void;
    };
  };
};

const SCRIPT = "https://accounts.google.com/gsi/client";

/** Loads Google's script once per page. */
let loading: Promise<Gsi> | null = null;
function loadGsi(): Promise<Gsi> {
  const w = window as unknown as { google?: Gsi };
  if (w.google?.accounts?.id) return Promise.resolve(w.google);
  return (loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => (w.google ? resolve(w.google) : reject(new Error("Google sign-in didn't load.")));
    s.onerror = () => {
      loading = null;
      reject(new Error("Couldn't reach Google. Check the connection, or log in with your password."));
    };
    document.head.appendChild(s);
  }));
}

/** onCredential: signs in with Google's ID token; throw to show an error. */
export function GoogleButton({ onCredential, onError }: { onCredential: (idToken: string) => Promise<void>; onError: (e: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "off">("loading");
  const [busy, setBusy] = useState(false);
  // The latest callbacks, for Google's callback (set up once).
  const handlers = useRef({ onCredential, onError });
  handlers.current = { onCredential, onError };

  useEffect(() => {
    let gone = false;
    (async () => {
      try {
        const res = await fetch("/auth/google");
        const { clientId } = (await res.json().catch(() => ({}))) as { clientId?: string | null };
        if (!clientId) return !gone && setState("off");
        const gsi = await loadGsi();
        if (gone || !box.current) return;
        gsi.accounts.id.initialize({
          client_id: clientId,
          callback: async ({ credential }) => {
            const { onCredential, onError } = handlers.current;
            if (!credential) return onError("Google sign-in didn't finish. Try again.");
            setBusy(true);
            onError(null);
            try {
              await onCredential(credential);
            } catch (e) {
              onError((e as Error).message);
            } finally {
              setBusy(false);
            }
          },
        });
        // As wide as the form (Google allows 200–400 px).
        const width = Math.max(200, Math.min(400, Math.floor(box.current.getBoundingClientRect().width)));
        gsi.accounts.id.renderButton(box.current, { theme: "outline", size: "large", text: "continue_with", shape: "rectangular", logo_alignment: "center", width });
        setState("ready");
      } catch (e) {
        if (gone) return;
        setState("off");
        handlers.current.onError((e as Error).message);
      }
    })();
    return () => {
      gone = true;
    };
  }, []);

  if (state === "off") return null;
  return (
    <div className="portal-google">
      <div aria-busy={busy} className={busy ? "portal-google-box busy" : "portal-google-box"}>
        {/* Google fills this box itself: React must never put anything inside it, or it trips over Google's changes. */}
        <div ref={box} className="gsi-target" />
        {state === "loading" && <div className="portal-google-skeleton">Loading Google sign-in…</div>}
      </div>
      {busy && <p className="muted small">Signing in with Google…</p>}
      <div className="portal-or">
        <span>or use your password</span>
      </div>
    </div>
  );
}
