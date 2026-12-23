import "dotenv/config";
import path from "node:path";

/** The web/ folder: Next.js and the npm scripts both run from it. Resolved at runtime, not bundled. */
const fromBackend = (p: string) => path.resolve(/* turbopackIgnore: true */ process.cwd(), p);

/**
 * Admins' second login step (the authenticator code) is skipped only with APP_ENV=development in web/.env. (Not
 * NODE_ENV: Next.js sets that itself, from the command that starts the server.)
 */
export const twoStepRequired = () => process.env.APP_ENV?.trim().toLowerCase() !== "development";

export const config = {
  port: Number(process.env.PORT ?? 8000),
  /** Secret used to sign login sessions. Changing it logs everyone out. */
  sessionSecret: process.env.SESSION_SECRET ?? "",
  /** PostgreSQL: users, plans, payments, scan allowances and usage counts (see lib/db.ts). */
  databaseUrl: process.env.DATABASE_URL?.trim() ?? "",
  /** "Continue with Google": the OAuth Web client ID(s) the app is built with (comma-separated). */
  googleClientIds: (process.env.GOOGLE_CLIENT_ID ?? "")
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean),
  /**
   * Sending template emails from users' Gmail: the OAuth web client and its secret, used to turn the sign-in code the
   * app gets into a Gmail refresh token. Set in the admin panel (Settings → API keys).
   */
  google: { webClientId: "", clientSecret: "" },
  /**
   * Razorpay API keys, for buying plans in the app. Without them, only the admin can give plans.
   * This and the Gemini, OpenAI and Azure keys below are set in the admin panel (lib/secrets.ts): the .env values
   * are only imported once, the first time.
   */
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID?.trim() ?? "",
    keySecret: process.env.RAZORPAY_KEY_SECRET?.trim() ?? "",
  },
  /** The server's public address (Razorpay sends buyers back to it). Taken from the request when empty. */
  /** Firebase Cloud Messaging (push notifications): a Firebase service account key, as a file path or the JSON itself. */
  fcmServiceAccount: process.env.FCM_SERVICE_ACCOUNT?.trim() ?? "",
  publicUrl: process.env.PUBLIC_URL?.trim().replace(/\/+$/, "") ?? "",
  /** Scans allowed per user per hour (protects the AI quota). */
  scansPerHour: Number(process.env.SCANS_PER_HOUR ?? 60),
  /** Gemini: fallback card reader while Azure isn't configured. */
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() ?? "",
  /** OpenAI (normal API key from platform.openai.com): reads the card photo directly, no separate OCR. */
  openai: {
    apiKey: process.env.OPENAI_API_KEY?.trim() ?? "",
    /** An OpenAI Admin key (admin panel → Settings): only used to read the organization's real usage for AI usage → Compare. */
    adminKey: "",
    model: process.env.OPENAI_MODEL?.trim() || "gpt-4.1-mini",
    /** Ask Nitya: a reasoning model, which plans several web searches (simpler models search the bare question). */
    askModel: process.env.OPENAI_ASK_MODEL?.trim() || "gpt-5.4-mini",
  },
  /** Tried in order; later ones are fallbacks when a model is overloaded or slow. Comma- or semicolon-separated. */
  geminiModels: (process.env.GEMINI_MODEL || "gemini-2.5-flash,gemini-3.5-flash")
    .split(/[,;]/)
    .map((m) => m.trim())
    .filter(Boolean),
  /** Azure Document Intelligence reads the text off the photo; OpenAI (OPENAI_API_KEY) then sorts it into fields. */
  azure: {
    docIntel: {
      endpoint: process.env.AZURE_DOCINTEL_ENDPOINT?.trim() ?? "",
      key: process.env.AZURE_DOCINTEL_KEY?.trim() ?? "",
      model: process.env.AZURE_DOCINTEL_MODEL?.trim() || "prebuilt-read",
      apiVersion: process.env.AZURE_DOCINTEL_API_VERSION?.trim() || "2024-11-30",
    },
  },
  /** WhatsApp Cloud API (Meta): sends the low-credit alerts (lib/creditAlerts.ts). Set in the admin panel. */
  whatsapp: { token: "", phoneId: "", template: "credit_low_alert" },
  /** Cloudflare Turnstile: the bot check on the admin panel's login (lib/loginGuard.ts). Set in the admin panel. */
  turnstile: { siteKey: "", secretKey: "" },
  /** The Android app, offered for download at /app.apk (no login needed). */
  apkPath: fromBackend(process.env.APK_PATH ?? "../release/nokard.apk"),
  /**
   * The link staff share (on WhatsApp, from the app) so people can download the latest app. Empty: this server's
   * /app.apk (PUBLIC_URL, or the address the app reached it at, which is localhost while developing).
   */
  appDownloadUrl: process.env.APP_DOWNLOAD_URL?.trim() ?? "",
  /**
   * System email (admin panel → Email): the mailbox used when no mail account is active there. Optional.
   * EMAIL_FROM is the sender, e.g. "NoKard <hello@example.com>" or just the address.
   */
  smtp: {
    host: process.env.SMTP_HOST?.trim() ?? "",
    port: Number(process.env.SMTP_PORT ?? 587),
    user: process.env.SMTP_USER?.trim() ?? "",
    pass: process.env.SMTP_PASS ?? "",
    from: process.env.EMAIL_FROM?.trim() ?? "",
  },
  /** Which library sends system email (lib/mailProvider.ts). Only "nodemailer" so far. */
  emailProvider: process.env.EMAIL_PROVIDER?.trim() || "nodemailer",
  /**
   * Where Google sends the admin back after connecting a Gmail mailbox (admin panel → Email → Mail accounts). Empty:
   * <PUBLIC_URL, or the admin panel's address>/admin/api/mail-accounts/oauth/google/callback. It must be listed under
   * "Authorized redirect URIs" of the Google web client (the one in Settings → API keys).
   */
  googleOauthRedirectUri: process.env.GOOGLE_OAUTH_REDIRECT_URI?.trim() ?? "",
};

/** Settings the Azure reader still needs (Document Intelligence for the text, OpenAI to sort it). */
export function missingAzureSettings(): string[] {
  return Object.entries({
    "Azure endpoint": config.azure.docIntel.endpoint,
    "Azure key": config.azure.docIntel.key,
    "OpenAI API key": config.openai.apiKey,
  })
    .filter(([, v]) => !v)
    .map(([k]) => k);
}

export type Reader = "azure" | "openai" | "gemini";

/**
 * Which AI reads cards: Azure Document Intelligence + OpenAI when both are set up, else OpenAI alone (reads the
 * photo itself) when OPENAI_API_KEY is set, else Gemini. EXTRACTOR=azure|openai|gemini forces one.
 */
export function cardReader(): Reader | "none" {
  const forced = process.env.EXTRACTOR?.trim().toLowerCase();
  if (forced === "azure" || forced === "openai" || forced === "gemini") return forced;
  if (!missingAzureSettings().length) return "azure";
  if (config.openai.apiKey) return "openai";
  return config.geminiApiKey ? "gemini" : "none";
}
