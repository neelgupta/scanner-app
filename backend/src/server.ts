import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defaultApp } from "./app.ts";
import { cardReader, config } from "./config.ts";
import { UserStore } from "./users.ts";

const online = process.argv.includes("--online");

/** IPv4 addresses a phone on the same Wi-Fi can use to reach this computer. */
function lanAddresses(): string[] {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal)
    .map((i) => i!.address);
}

function findCloudflared(): string {
  const candidates = [process.env.CLOUDFLARED_PATH, path.join(os.homedir(), "development", "cloudflared")];
  return candidates.find((p) => p && fs.existsSync(p)) ?? "cloudflared";
}

/** Stops the tunnel together with the server. */
function stopWith(child: ReturnType<typeof spawn>) {
  const stop = () => {
    child.kill();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

/**
 * Fixed address: a named Cloudflare tunnel (CLOUDFLARE_TUNNEL_TOKEN + PUBLIC_URL in .env), set up in the
 * Cloudflare dashboard with a public hostname pointing at http://localhost:<PORT>.
 */
function startNamedTunnel(token: string, publicUrl: string) {
  const bin = findCloudflared();
  // The token goes in the environment (TUNNEL_TOKEN), not the command line, so it isn't visible in `ps`.
  const child = spawn(bin, ["tunnel", "--no-autoupdate", "run"], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, TUNNEL_TOKEN: token },
  });
  let announced = false;
  const onOutput = (chunk: Buffer) => {
    const text = chunk.toString();
    if (!announced && /Registered tunnel connection/.test(text)) {
      announced = true;
      console.log(`\n🌐 Public address (fixed): ${publicUrl || "(set PUBLIC_URL in .env)"}\n`);
    }
    const err = text.match(/ERR[^\n]*/);
    if (err && !announced) console.error(`✗ cloudflared: ${err[0].slice(0, 300)}`);
  };
  child.stdout.on("data", onOutput);
  child.stderr.on("data", onOutput);
  child.on("error", () => console.error(`✗ Couldn't start cloudflared (${bin}).`));
  child.on("exit", (code) => code && console.error(`✗ Cloudflare tunnel stopped (exit ${code}). Check CLOUDFLARE_TUNNEL_TOKEN.`));
  stopWith(child);
}

/** Without a tunnel token: a temporary Cloudflare address that changes on every restart. */
function startCloudflare() {
  const token = process.env.CLOUDFLARE_TUNNEL_TOKEN?.trim();
  if (token) return startNamedTunnel(token, process.env.PUBLIC_URL?.trim().replace(/\/+$/, "") ?? "");
  const bin = findCloudflared();
  const child = spawn(bin, ["tunnel", "--no-autoupdate", "--url", `http://localhost:${config.port}`], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let announced = false;
  const onOutput = (chunk: Buffer) => {
    const match = chunk.toString().match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (match && !announced) {
      announced = true;
      console.log(`\n🌐 Temporary public address (changes on every restart): ${match[0]}\n`);
    }
  };
  child.stdout.on("data", onOutput);
  child.stderr.on("data", onOutput);
  child.on("error", () => console.error(`✗ Couldn't start cloudflared (${bin}).`));
  stopWith(child);
}

defaultApp().listen(config.port, "0.0.0.0", () => {
  console.log(`\nCard scanner backend running on port ${config.port}`);
  if (!config.sessionSecret) console.log("⚠  SESSION_SECRET is not set. Nobody can log in until you set it.");
  const reader = cardReader();
  if (reader === "azure") {
    console.log(`Card reading: Azure (Document Intelligence ${config.azure.docIntel.model} + OpenAI deployment "${config.azure.openai.deployment}")`);
  } else if (reader === "gemini") {
    console.log(`Card reading: Google Gemini (${config.geminiModels.join(", ")}); fill in the AZURE_* settings to switch to Azure`);
  } else {
    console.log("⚠  No AI set up: fill in the AZURE_* settings (or GEMINI_API_KEY) in .env. Scanning will fail until then.");
  }
  const users = new UserStore(config.usersFile).list().length;
  console.log(users ? `Users: ${users}` : "⚠  No users yet. Add one with: npm run users -- add <username>");

  if (!process.env.K_SERVICE) {
    // Local run (not Cloud Run)
    const ip = lanAddresses()[0];
    console.log(`Same Wi-Fi address: http://${ip ?? "localhost"}:${config.port}`);
    if (online) startCloudflare();
  }
});
