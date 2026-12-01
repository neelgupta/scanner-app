import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const config = {
  port: Number(process.env.PORT ?? 8000),
  /** Secret used to sign login sessions. Changing it logs everyone out. */
  sessionSecret: process.env.SESSION_SECRET ?? "",
  /** App user accounts (created with `npm run users`). On Cloud Run: a mounted secret. */
  usersFile: path.resolve(backendDir, process.env.USERS_FILE ?? "users.json"),
  /** Scans allowed per user per hour (protects the AI quota). */
  scansPerHour: Number(process.env.SCANS_PER_HOUR ?? 60),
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
  apkPath: path.resolve(backendDir, process.env.APK_PATH ?? "../release/card-scanner.apk"),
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
