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
  /** Scans allowed per user per hour (protects the Gemini quota). */
  scansPerHour: Number(process.env.SCANS_PER_HOUR ?? 60),
  geminiApiKey: process.env.GEMINI_API_KEY ?? "",
  /** Tried in order; later ones are fallbacks when a model is overloaded or slow. Comma- or semicolon-separated. */
  geminiModels: (process.env.GEMINI_MODEL || "gemini-2.5-flash,gemini-3.5-flash")
    .split(/[,;]/)
    .map((m) => m.trim())
    .filter(Boolean),
  /** The Android app, offered for download at /app.apk (no login needed). */
  apkPath: path.resolve(backendDir, process.env.APK_PATH ?? "../release/card-scanner.apk"),
};
