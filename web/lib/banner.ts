/** Startup message (printed once by instrumentation.ts): which AI reads cards, missing settings, users, addresses. */
import os from "node:os";
import { cardReader, config } from "./config";
import { UserStore } from "./users";

/** IPv4 addresses a phone on the same Wi-Fi can use to reach this computer. */
function lanAddresses(): string[] {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal)
    .map((i) => i!.address);
}

export function printBanner() {
  const port = Number(process.env.PORT ?? config.port);
  console.log(`\nCard Scanner server (Next.js) running on port ${port}`);
  if (!config.sessionSecret) console.log("⚠  SESSION_SECRET is not set. Nobody can log in until you set it.");
  const reader = cardReader();
  if (reader === "azure") {
    console.log(`Card reading: Azure (Document Intelligence ${config.azure.docIntel.model} + OpenAI deployment "${config.azure.openai.deployment}")`);
  } else if (reader === "gemini") {
    console.log(`Card reading: Google Gemini (${config.geminiModels.join(", ")}); fill in the AZURE_* settings to switch to Azure`);
  } else {
    console.log("⚠  No AI set up: fill in the AZURE_* settings (or GEMINI_API_KEY) in .env. Scanning will fail until then.");
  }
  const users = new UserStore(config.usersFile).list();
  const admins = users.filter((u) => u.admin).length;
  console.log(`App users: ${users.length - admins}`);
  if (!admins) console.log("⚠  No admin yet: set ADMIN_USERNAME / ADMIN_PASSWORD in .env and run: npm run seed");
  if (!process.env.K_SERVICE) {
    console.log(`Same Wi-Fi address: http://${lanAddresses()[0] ?? "localhost"}:${port}`);
    if (process.env.PUBLIC_URL) console.log(`Public address: ${process.env.PUBLIC_URL}`);
    console.log(`Admin panel: http://localhost:${port}/admin`);
  }
}
