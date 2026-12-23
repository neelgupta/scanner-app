/**
 * API keys set in the admin panel (Settings → API keys): Razorpay, Gemini, OpenAI (and its model) and Azure.
 *
 * They're kept in the settings table (key 'secrets'), encrypted with a key made from SESSION_SECRET, and copied into
 * `config` so the card readers and payments use them. The admin panel is the only source: the first time the server
 * runs with this, the values in web/.env are imported once (so nothing stops working), and .env is ignored after that.
 * Changes are picked up by the server within a few seconds, without a restart.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { config } from "./config";
import type { Db } from "./db";

export const SECRET_NAMES = [
  "razorpayKeyId",
  "razorpayKeySecret",
  "geminiApiKey",
  "openaiApiKey",
  "openaiModel",
  "openaiAdminKey",
  "azureEndpoint",
  "azureKey",
  "googleWebClientId",
  "googleClientSecret",
  "whatsappToken",
  "whatsappPhoneId",
  "whatsappTemplate",
  "turnstileSiteKey",
  "turnstileSecretKey",
] as const;
export type SecretName = (typeof SECRET_NAMES)[number];
export type Secrets = Partial<Record<SecretName, string>>;

/** Shown in full in the admin panel (not secret); the rest only as their last 4 characters. */
const VISIBLE: SecretName[] = ["razorpayKeyId", "openaiModel", "azureEndpoint", "googleWebClientId", "whatsappPhoneId", "whatsappTemplate", "turnstileSiteKey"];

/** The OpenAI model when none is set in the admin panel. */
export const DEFAULT_OPENAI_MODEL = "gpt-4.1-mini";

type Stored = {
  /** name → encrypted value ("iv.tag.data", base64). */
  values: Partial<Record<SecretName, string>>;
  updatedAt?: string;
  updatedBy?: string;
  importedFromEnv?: boolean;
  /** Settings .env has already been checked for (each is imported from .env at most once, even if added later). */
  known?: SecretName[];
};

/** The settings the first version of this had (stores made then are marked as having checked .env for these). */
const ORIGINAL: SecretName[] = ["razorpayKeyId", "razorpayKeySecret", "geminiApiKey", "openaiApiKey", "azureEndpoint", "azureKey"];

/** What the admin panel sees: which keys are set, never the secrets themselves. */
export type SecretsView = {
  keys: Record<SecretName, { set: boolean; shown: string | null }>;
  updatedAt: string | null;
  updatedBy: string | null;
  importedFromEnv: boolean;
  /** Stored values that couldn't be decrypted (SESSION_SECRET changed): they need entering again. */
  unreadable: SecretName[];
};

/** The values in web/.env when the server started (only used for the one-time import). */
const fromEnv: Secrets = {
  razorpayKeyId: config.razorpay.keyId,
  razorpayKeySecret: config.razorpay.keySecret,
  geminiApiKey: config.geminiApiKey,
  openaiApiKey: config.openai.apiKey,
  openaiModel: process.env.OPENAI_MODEL?.trim() ?? "",
  azureEndpoint: config.azure.docIntel.endpoint,
  azureKey: config.azure.docIntel.key,
  googleWebClientId: process.env.GOOGLE_WEB_CLIENT_ID?.trim() ?? "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "",
};

function cipherKey(): Buffer {
  return createHash("sha256").update(`nokard-api-keys|${config.sessionSecret}`).digest();
}

export function encrypt(text: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", cipherKey(), iv);
  const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}

export function decrypt(blob: string): string | null {
  try {
    const [iv, tag, data] = blob.split(".").map((s) => Buffer.from(s, "base64"));
    const d = createDecipheriv("aes-256-gcm", cipherKey(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

const last4 = (v: string) => `••••${v.slice(-4)}`;

export class SecretStore {
  constructor(private readonly db: Db) {}

  private async read(): Promise<Stored | null> {
    const [r] = await this.db.query("select value from settings where key = 'secrets'");
    return r?.value ?? null;
  }

  private async write(s: Stored): Promise<void> {
    await this.db.query(
      "insert into settings (key, value) values ('secrets', $1::jsonb) on conflict (key) do update set value = excluded.value",
      [JSON.stringify(s)],
    );
  }

  /** The keys in use (decrypted). Imports web/.env the very first time. */
  async load(): Promise<{ values: Secrets; unreadable: SecretName[]; stored: Stored }> {
    let stored = await this.read();
    if (!stored) {
      stored = { values: {}, importedFromEnv: true, updatedAt: new Date().toISOString(), updatedBy: ".env (imported)", known: [] };
    }
    // Each setting is imported from .env at most once: all of them the first time, and a setting added in a later
    // version (like the OpenAI model) the first time that version runs. Stores from before `known` had the first six.
    const known = new Set<SecretName>(stored.known ?? ORIGINAL);
    const missing = SECRET_NAMES.filter((n) => !known.has(n));
    if (missing.length || !stored.known) {
      let count = 0;
      for (const n of missing) {
        if (fromEnv[n] && !stored.values[n]) {
          stored.values[n] = encrypt(fromEnv[n]!);
          count++;
        }
        known.add(n);
      }
      stored.known = [...known];
      await this.write(stored);
      if (count) console.log(`API keys: imported ${count} from web/.env into the admin panel. Manage them in Settings.`);
    }
    const values: Secrets = {};
    const unreadable: SecretName[] = [];
    for (const n of SECRET_NAMES) {
      const blob = stored.values[n];
      if (!blob) continue;
      const v = decrypt(blob);
      if (v === null) unreadable.push(n);
      else values[n] = v;
    }
    return { values, unreadable, stored };
  }

  async view(): Promise<SecretsView> {
    const { values, unreadable, stored } = await this.load();
    const keys = {} as SecretsView["keys"];
    for (const n of SECRET_NAMES) {
      const v = values[n];
      keys[n] = { set: !!v, shown: v ? (VISIBLE.includes(n) ? v : last4(v)) : null };
    }
    return {
      keys,
      updatedAt: stored.updatedAt ?? null,
      updatedBy: stored.updatedBy ?? null,
      importedFromEnv: !!stored.importedFromEnv,
      unreadable,
    };
  }

  /** Sets (non-empty string) or clears (null) the given keys; keys not mentioned stay as they are. */
  async update(changes: Partial<Record<SecretName, string | null>>, by: string): Promise<void> {
    const { stored } = await this.load();
    const values = { ...stored.values };
    for (const n of SECRET_NAMES) {
      if (!(n in changes)) continue;
      const v = changes[n]?.trim();
      if (v) values[n] = encrypt(v);
      else delete values[n];
    }
    await this.write({ values, updatedAt: new Date().toISOString(), updatedBy: by, importedFromEnv: false, known: stored.known });
  }
}

/** Puts the keys into `config`, where the card readers and payments read them. Returns true if Razorpay's changed. */
export function applySecrets(v: Secrets): boolean {
  const before = `${config.razorpay.keyId}|${config.razorpay.keySecret}`;
  config.razorpay.keyId = v.razorpayKeyId ?? "";
  config.razorpay.keySecret = v.razorpayKeySecret ?? "";
  config.geminiApiKey = v.geminiApiKey ?? "";
  config.openai.apiKey = v.openaiApiKey ?? "";
  config.openai.model = v.openaiModel || DEFAULT_OPENAI_MODEL;
  config.openai.adminKey = v.openaiAdminKey ?? "";
  config.azure.docIntel.endpoint = (v.azureEndpoint ?? "").replace(/\/+$/, "");
  config.azure.docIntel.key = v.azureKey ?? "";
  // The app's web client (GOOGLE_WEB_CLIENT_ID in the app build); without one set, the first GOOGLE_CLIENT_ID.
  config.google.webClientId = v.googleWebClientId || config.googleClientIds[0] || "";
  config.google.clientSecret = v.googleClientSecret ?? "";
  config.whatsapp.token = v.whatsappToken ?? "";
  config.whatsapp.phoneId = v.whatsappPhoneId ?? "";
  config.whatsapp.template = v.whatsappTemplate || "credit_low_alert";
  config.turnstile.siteKey = v.turnstileSiteKey ?? "";
  config.turnstile.secretKey = v.turnstileSecretKey ?? "";
  return `${config.razorpay.keyId}|${config.razorpay.keySecret}` !== before;
}
