"use client";

/**
 * Settings → API keys: Razorpay, OpenAI, Gemini and Azure. The server keeps them encrypted and uses them
 * within seconds of saving; secrets are only ever shown here as ••••1234. Each service has a Test button.
 */
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Expired, api, can, timeAgo, useAdmin } from "./client";
import { Dialog, type DialogSpec } from "./Dialog";

type Name =
  | "razorpayKeyId"
  | "razorpayKeySecret"
  | "geminiApiKey"
  | "openaiApiKey"
  | "openaiModel"
  | "openaiAdminKey"
  | "azureEndpoint"
  | "azureKey"
  | "googleWebClientId"
  | "googleClientSecret"
  | "whatsappToken"
  | "whatsappPhoneId"
  | "whatsappTemplate"
  | "turnstileSiteKey"
  | "turnstileSecretKey";
type Service = "razorpay" | "openai" | "gemini" | "azure" | "google" | "whatsapp" | "turnstile";
type View = {
  keys: Record<Name, { set: boolean; shown: string | null }>;
  updatedAt: string | null;
  updatedBy: string | null;
  importedFromEnv: boolean;
  unreadable: Name[];
  reader: "azure" | "openai" | "gemini" | "none";
  googleDefaultClientId: string | null;
};

type Field = { name: Name; label: string; secret: boolean; placeholder: string; optional?: { fallback: string } };
type Group = { service: Service; title: string; help: string; fields: Field[] };

const GROUPS: Group[] = [
  {
    service: "razorpay",
    title: "Razorpay · online payment",
    help: "Razorpay Dashboard → Account & Settings → API Keys. Test keys start with rzp_test_, live keys with rzp_live_.",
    fields: [
      { name: "razorpayKeyId", label: "Key ID", secret: false, placeholder: "rzp_live_…" },
      { name: "razorpayKeySecret", label: "Key secret", secret: true, placeholder: "Key secret" },
    ],
  },
  {
    service: "openai",
    title: "OpenAI · reads cards",
    help: "platform.openai.com → API keys. Used to read cards (alone, or with Azure). Leave the model empty for gpt-4.1-mini. The Admin key (platform.openai.com → Admin keys, read-only is enough) lets the AI usage page compare with OpenAI's real numbers.",
    fields: [
      { name: "openaiApiKey", label: "API key", secret: true, placeholder: "sk-…" },
      { name: "openaiModel", label: "Model", secret: false, placeholder: "gpt-4.1-mini", optional: { fallback: "gpt-4.1-mini (default)" } },
      {
        name: "openaiAdminKey",
        label: "Admin key (optional)",
        secret: true,
        placeholder: "sk-admin-…",
        optional: { fallback: "Not set: AI usage can't compare with OpenAI's own numbers" },
      },
    ],
  },
  {
    service: "gemini",
    title: "Google Gemini · backup card reader",
    help: "aistudio.google.com → Get API key. Used only when there's no OpenAI key.",
    fields: [{ name: "geminiApiKey", label: "API key", secret: true, placeholder: "AIza…" }],
  },
  {
    service: "azure",
    title: "Azure Document Intelligence · reads the text",
    help: "Azure portal → your Document Intelligence resource → Keys and Endpoint. Used together with OpenAI.",
    fields: [
      { name: "azureEndpoint", label: "Endpoint", secret: false, placeholder: "https://your-resource.cognitiveservices.azure.com/" },
      { name: "azureKey", label: "Key", secret: true, placeholder: "Key 1" },
    ],
  },
  {
    service: "google",
    title: "Google · Gmail for email templates",
    help:
      "Google Cloud Console → APIs & Services → Credentials → the Web client the app signs in with (its ID is the app's GOOGLE_WEB_CLIENT_ID). Also enable the Gmail API and add the gmail.send scope to the OAuth consent screen.",
    fields: [
      {
        name: "googleWebClientId",
        label: "Web client ID",
        secret: false,
        placeholder: "1234-abc.apps.googleusercontent.com",
        optional: { fallback: "The first GOOGLE_CLIENT_ID in .env" },
      },
      { name: "googleClientSecret", label: "Client secret", secret: true, placeholder: "GOCSPX-…" },
    ],
  },
];

const WHATSAPP_GROUP: Group = {
  service: "whatsapp",
  title: "WhatsApp · low-credit alerts",
  help:
    "Meta for Developers → your app → WhatsApp → API setup: a permanent access token and the Phone number ID. Create a template (category Utility, English) named like the one below with this body: \"Your {{1}} credit is low: about {{2}} left (alert limit {{3}}). Please add credit.\"",
  fields: [
    { name: "whatsappToken", label: "Access token", secret: true, placeholder: "EAAG…" },
    { name: "whatsappPhoneId", label: "Phone number ID", secret: false, placeholder: "1234567890" },
    { name: "whatsappTemplate", label: "Template name", secret: false, placeholder: "credit_low_alert", optional: { fallback: "credit_low_alert (default)" } },
  ],
};
GROUPS.push(WHATSAPP_GROUP);
GROUPS.push({
  service: "turnstile",
  title: "Cloudflare Turnstile · bot check on the admin login",
  help:
    "dash.cloudflare.com → Turnstile → Add widget (free). Add this panel's domain as a hostname and choose Managed. Both keys are needed; with them saved, the login asks for the check. If it ever locks you out, start the server with TURNSTILE_DISABLED=1.",
  fields: [
    { name: "turnstileSiteKey", label: "Site key", secret: false, placeholder: "0x4AAA…" },
    { name: "turnstileSecretKey", label: "Secret key", secret: true, placeholder: "0x4AAA…" },
  ],
});

const READER: Record<View["reader"], string> = {
  azure: "Azure Document Intelligence + OpenAI",
  openai: "OpenAI",
  gemini: "Google Gemini",
  none: "nothing yet: scanning fails until an OpenAI or Gemini key is added",
};

export function ApiKeysCard({ onExpired }: { onExpired: (m: string) => void }) {
  const { me } = useAdmin();
  const canEdit = can(me, "settings", "edit");
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Service | null>(null);
  const [tests, setTests] = useState<Partial<Record<Service, { busy?: boolean; ok?: boolean; message?: string }>>>({});
  const [dialog, setDialog] = useState<DialogSpec | null>(null);

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof Expired) onExpired(e.message);
      else setError((e as Error).message);
    },
    [onExpired],
  );

  useEffect(() => {
    api<View>("GET", "/admin/api/keys").then(setView, fail);
  }, [fail]);

  const test = async (service: Service) => {
    setTests((t) => ({ ...t, [service]: { busy: true } }));
    try {
      const r = await api<{ ok: boolean; message: string }>("POST", "/admin/api/keys/test", { service });
      setTests((t) => ({ ...t, [service]: r }));
    } catch (e) {
      setTests((t) => ({ ...t, [service]: undefined }));
      fail(e);
    }
  };

  const save = async (service: Service, changes: Partial<Record<Name, string | null>>) => {
    setError(null);
    const v = await api<View>("PUT", "/admin/api/keys", changes);
    setView(v);
    setEditing(null);
    // Check the new keys straight away, if the service has everything it needs.
    const g = GROUPS.find((x) => x.service === service)!;
    if (g.fields.every((f) => f.optional || v.keys[f.name].set)) await test(service);
    else setTests((t) => ({ ...t, [service]: undefined }));
  };

  const remove = (g: Group) =>
    setDialog({
      title: `Remove the ${g.title.split(" · ")[0]} keys?`,
      message:
        g.service === "razorpay"
          ? "Users won't be able to buy plans in the app until new keys are added. Admins can still give plans."
          : g.service === "turnstile"
            ? "The admin login will no longer check for bots."
          : g.service === "whatsapp"
            ? "Low-credit alerts will go out by email only until it's added again."
            : g.service === "google"
            ? "Template emails stop going out from users' Gmail until it's added again (they wait, they aren't lost)."
            : "Cards won't be read with this service until a new key is added.",
      confirmLabel: "Remove",
      danger: true,
      onConfirm: async () => {
        try {
          await save(g.service, Object.fromEntries(g.fields.map((f) => [f.name, null])));
        } catch (e) {
          if (e instanceof Expired) onExpired(e.message);
          else return (e as Error).message;
        }
      },
    });

  return (
    <div className="card">
      <div className="card-head" style={{ padding: 0 }}>
        <div>
          <h2>API keys</h2>
          <p className="muted" style={{ margin: 0 }}>
            The server uses these for payments and reading cards. They're stored encrypted, take effect within seconds, and
            secrets are never shown in full.
          </p>
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      {!view && !error && <p className="muted">Loading…</p>}

      {view && (
        <>
          <p className="keys-meta">
            Cards are read with <strong>{READER[view.reader]}</strong>.
            {view.updatedAt &&
              (view.importedFromEnv
                ? " Imported from web/.env: you can now delete these keys from .env, the server uses the ones here."
                : ` Last changed ${timeAgo(view.updatedAt)}${view.updatedBy ? ` by ${view.updatedBy}` : ""}.`)}
          </p>
          {view.unreadable.length > 0 && (
            <p className="card notice" style={{ margin: "0 0 12px" }}>
              Some saved keys can&apos;t be read because SESSION_SECRET changed. Enter them again below.
            </p>
          )}

          <div className="keys">
            {GROUPS.map((g) => {
              const t = tests[g.service];
              const anySet = g.fields.some((f) => !f.optional && view.keys[f.name].set);
              return (
                <section key={g.service} className="keys-group">
                  <div className="keys-head">
                    <div>
                      <h3>{g.title}</h3>
                      <p className="muted">{g.help}</p>
                    </div>
                    {editing !== g.service && canEdit && (
                      <div className="row">
                        {anySet && (
                          <button onClick={() => test(g.service)} disabled={t?.busy}>
                            {t?.busy ? "Testing…" : "Test"}
                          </button>
                        )}
                        <button className={anySet ? "" : "primary"} onClick={() => setEditing(g.service)}>
                          {anySet ? "Change" : "Add"}
                        </button>
                        {anySet && (
                          <button className="link danger" onClick={() => remove(g)}>
                            Remove
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {editing === g.service ? (
                    <KeyForm group={g} view={view} onCancel={() => setEditing(null)} onSave={(c) => save(g.service, c)} onExpired={onExpired} />
                  ) : (
                    <dl className="keys-list">
                      {g.fields.map((f) => (
                        <div key={f.name}>
                          <dt>{f.label}</dt>
                          <dd>
                            {view.keys[f.name].set ? (
                              <code className="inline">{view.keys[f.name].shown}</code>
                            ) : (
                              <span className="muted">{f.optional ? f.optional.fallback : "Not set"}</span>
                            )}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  {g.service === "google" && (
                    <GmailGuide open={!view.keys.googleClientSecret.set} clientId={view.keys.googleWebClientId.shown ?? view.googleDefaultClientId} />
                  )}
                  {t && !t.busy && t.message && <p className={t.ok ? "keys-test ok" : "keys-test bad"}>{t.message}</p>}
                </section>
              );
            })}
          </div>
        </>
      )}
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** Edits one service's keys. A secret left empty keeps the saved one. */
function KeyForm({
  group,
  view,
  onCancel,
  onSave,
  onExpired,
}: {
  group: Group;
  view: View;
  onCancel: () => void;
  onSave: (changes: Partial<Record<Name, string | null>>) => Promise<void>;
  onExpired: (m: string) => void;
}) {
  const [values, setValues] = useState<Partial<Record<Name, string>>>(() =>
    Object.fromEntries(group.fields.filter((f) => !f.secret).map((f) => [f.name, view.keys[f.name].shown ?? ""])),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const changes: Partial<Record<Name, string | null>> = {};
    for (const f of group.fields) {
      const v = values[f.name]?.trim() ?? "";
      if (v) changes[f.name] = v;
      // An optional field emptied: back to its default.
      else if (f.optional && !f.secret && view.keys[f.name].set) changes[f.name] = null;
      else if (!f.optional && !view.keys[f.name].set) return setError(`Enter the ${f.label.toLowerCase()}.`);
    }
    if (!Object.keys(changes).length) return onCancel();
    setBusy(true);
    setError(null);
    try {
      await onSave(changes);
    } catch (e) {
      if (e instanceof Expired) onExpired(e.message);
      else setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="keys-form">
      {group.fields.map((f) => (
        <label key={f.name}>
          {f.label}
          <input
            type={f.secret ? "password" : "text"}
            autoComplete="off"
            spellCheck={false}
            value={values[f.name] ?? ""}
            placeholder={f.secret && view.keys[f.name].set ? `Leave empty to keep ${view.keys[f.name].shown}` : f.placeholder}
            onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
          />
        </label>
      ))}
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? "Saving…" : "Save and test"}
        </button>
        <button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * The one-time Google setup for sending template emails, step by step with direct links (only the app owner does
 * this; users just tap Connect Gmail in the app). Open until the client secret is saved.
 */
function GmailGuide({ open, clientId }: { open: boolean; clientId: string | null }) {
  const link = (href: string, text: string) => (
    <a href={href} target="_blank" rel="noreferrer">
      {text} ↗
    </a>
  );
  return (
    <details className="keys-guide" open={open}>
      <summary>Setup steps (once, about 5 minutes). Your users then only tap “Connect Gmail” in the app.</summary>
      <ol>
        <li>
          Open {link("https://console.cloud.google.com/apis/library/gmail.googleapis.com", "Gmail API")} in the Google Cloud
          project the app signs in with, and click <strong>Enable</strong>.
        </li>
        <li>
          Open {link("https://console.cloud.google.com/auth/scopes", "Data access")} → <strong>Add or remove scopes</strong>,
          search <code className="inline">gmail.send</code>, tick it, then <strong>Update</strong> and <strong>Save</strong>.
        </li>
        <li>
          Open {link("https://console.cloud.google.com/auth/audience", "Audience")}. While the app is in <em>Testing</em>, add
          the Gmail address of each person who will send emails under <strong>Test users</strong> (up to 100). To let everyone
          use it, click <strong>Publish app</strong> and complete Google&apos;s verification (it reviews the gmail.send
          permission, usually a few days).
        </li>
        <li>
          Open {link("https://console.cloud.google.com/auth/clients", "Clients")} and click the <strong>Web client</strong>
          {clientId ? (
            <>
              {" "}
              <code className="inline">{clientId.slice(0, 24)}…</code>
            </>
          ) : null}
          . Copy its <strong>Client secret</strong> (it starts with GOCSPX-). If none is shown, click <strong>Add secret</strong>.
        </li>
        <li>
          Back here: click <strong>Add</strong> above, paste the secret into <strong>Client secret</strong>, leave Web client ID
          empty, and click <strong>Save and test</strong>.
        </li>
      </ol>
    </details>
  );
}
