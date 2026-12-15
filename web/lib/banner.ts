/** Startup message (printed once by instrumentation.ts): which AI reads cards, missing settings, users, addresses. */
import os from "node:os";
import { logOpenAIModels } from "./askCard";
import { cardReader, config } from "./config";
import { deps, syncApiKeys } from "./http";

/** IPv4 addresses a phone on the same Wi-Fi can use to reach this computer. */
function lanAddresses(): string[] {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal)
    .map((i) => i!.address);
}

export async function printBanner() {
  const port = Number(process.env.PORT ?? config.port);
  console.log(`\nCard Scanner server (Next.js) running on port ${port}`);
  if (!config.sessionSecret) console.log("⚠  SESSION_SECRET is not set. Nobody can log in until you set it.");
  try {
    await syncApiKeys(true);
  } catch (e) {
    console.log(`⚠  Couldn't load the API keys from the database: ${(e as Error).message}`);
  }
  const reader = cardReader();
  if (reader === "azure") {
    console.log(`Card reading: Azure Document Intelligence (${config.azure.docIntel.model}) + OpenAI (${config.openai.model})`);
  } else if (reader === "openai") {
    console.log(`Card reading: OpenAI (${config.openai.model})`);
  } else if (reader === "gemini") {
    console.log(`Card reading: Google Gemini (${config.geminiModels.join(", ")}); add an OpenAI key in the admin panel to switch`);
  } else {
    console.log("⚠  No AI set up: add an OpenAI or Gemini API key in the admin panel (Settings). Scanning fails until then.");
  }
  // Card reading (after Azure's OCR) and Ask Nitya use OpenAI unless Gemini reads the cards.
  if (reader === "azure" || reader === "openai") await logOpenAIModels();
  try {
    const [allUsers, plans, settings] = await Promise.all([deps.users.list(), deps.billing.plans(), deps.billing.settings()]);
    const users = allUsers.filter((u) => !u.removedAt);
    const admins = users.filter((u) => u.admin).length;
    console.log(`Database: connected. App users: ${users.length - admins}`);
    if (!admins) console.log("⚠  No admin yet: set ADMIN_USERNAME / ADMIN_PASSWORD in .env and run: npm run seed");
    console.log(`Plans: ${plans.filter((p) => p.active).length} offered in the app, ${settings.freeScans} free scans per user`);
  } catch (e) {
    console.log(`⚠  Can't use the database: ${(e as Error).message}`);
    console.log("   Check DATABASE_URL in .env and that PostgreSQL is running. Logins and scans fail until then.");
  }
  if (!config.razorpay.keyId || !config.razorpay.keySecret)
    console.log("⚠  Online payment is off: add the Razorpay keys in the admin panel (Settings); admins can still give plans");
  if (!process.env.K_SERVICE) {
    console.log(`Same Wi-Fi address: http://${lanAddresses()[0] ?? "localhost"}:${port}`);
    if (process.env.PUBLIC_URL) console.log(`Public address: ${process.env.PUBLIC_URL}`);
    console.log(`Admin panel: http://localhost:${port}/admin`);
  }
}
