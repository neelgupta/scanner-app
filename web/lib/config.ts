import "dotenv/config";
import path from "node:path";

/** The web/ folder: Next.js and the npm scripts both run from it. Resolved at runtime, not bundled. */
const fromBackend = (p: string) => path.resolve(/* turbopackIgnore: true */ process.cwd(), p);

export const config = {
  port: Number(process.env.PORT ?? 8000),
  /** Secret used to sign login sessions. Changing it logs everyone out. */
  sessionSecret: process.env.SESSION_SECRET ?? "",
  /** PostgreSQL: users, plans, payments, scan allowances and usage counts (see lib/db.ts). */
  databaseUrl: process.env.DATABASE_URL?.trim() ?? "",
  /** Razorpay API keys, for buying plans in the app. Without them, only the admin can give plans. */
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID?.trim() ?? "",
    keySecret: process.env.RAZORPAY_KEY_SECRET?.trim() ?? "",
  },
  /** The server's public address (Razorpay sends buyers back to it). Taken from the request when empty. */
  publicUrl: process.env.PUBLIC_URL?.trim().replace(/\/+$/, "") ?? "",
  /** Scans allowed per user per hour (protects the AI quota). */
  scansPerHour: Number(process.env.SCANS_PER_HOUR ?? 60),
  /** Gemini: fallback card reader while Azure isn't configured. */
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() ?? "",
  /** Tried in order; later ones are fallbacks when a model is overloaded or slow. Comma- or semicolon-separated. */
  geminiModels: (process.env.GEMINI_MODEL || "gemini-2.5-flash,gemini-3.5-flash")
    .split(/[,;]/)
    .map((m) => m.trim())
    .filter(Boolean),
  /** Azure: Document Intelligence reads the text, Azure OpenAI sorts it into fields. */
  azure: {
    docIntel: {
      endpoint: process.env.AZURE_DOCINTEL_ENDPOINT?.trim() ?? "",
      key: process.env.AZURE_DOCINTEL_KEY?.trim() ?? "",
      model: process.env.AZURE_DOCINTEL_MODEL?.trim() || "prebuilt-read",
      apiVersion: process.env.AZURE_DOCINTEL_API_VERSION?.trim() || "2024-11-30",
    },
    openai: {
      endpoint: process.env.AZURE_OPENAI_ENDPOINT?.trim() ?? "",
      key: process.env.AZURE_OPENAI_KEY?.trim() ?? "",
      deployment: process.env.AZURE_OPENAI_DEPLOYMENT?.trim() ?? "",
      apiVersion: process.env.AZURE_OPENAI_API_VERSION?.trim() || "2024-10-21",
    },
  },
  /** The Android app, offered for download at /app.apk (no login needed). */
  apkPath: fromBackend(process.env.APK_PATH ?? "../release/card-scanner.apk"),
};

/** Azure settings that are still empty. */
export function missingAzureSettings(): string[] {
  const { docIntel, openai } = config.azure;
  return Object.entries({
    AZURE_DOCINTEL_ENDPOINT: docIntel.endpoint,
    AZURE_DOCINTEL_KEY: docIntel.key,
    AZURE_OPENAI_ENDPOINT: openai.endpoint,
    AZURE_OPENAI_KEY: openai.key,
    AZURE_OPENAI_DEPLOYMENT: openai.deployment,
  })
    .filter(([, v]) => !v)
    .map(([k]) => k);
}

/**
 * Which AI reads cards and writes drafts: Azure when all its settings are filled in, otherwise Gemini
 * when GEMINI_API_KEY is set. EXTRACTOR=azure or EXTRACTOR=gemini forces one.
 */
export function cardReader(): "azure" | "gemini" | "none" {
  const forced = process.env.EXTRACTOR?.trim().toLowerCase();
  if (forced === "azure" || forced === "gemini") return forced;
  if (!missingAzureSettings().length) return "azure";
  return config.geminiApiKey ? "gemini" : "none";
}
