import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defaultApp } from "./app.ts";
import { config } from "./config.ts";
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

/** Development only: a temporary public https address via a Cloudflare quick tunnel. */
function startTunnel() {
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
  const stop = () => {
    child.kill();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

defaultApp().listen(config.port, "0.0.0.0", () => {
  console.log(`\nCard scanner backend running on port ${config.port}`);
  if (!config.sessionSecret) console.log("⚠  SESSION_SECRET is not set. Nobody can log in until you set it.");
  if (!config.geminiApiKey) console.log("⚠  GEMINI_API_KEY is not set. Scanning will fail until you set it.");
  const users = new UserStore(config.usersFile).list().length;
  console.log(users ? `Users: ${users}` : "⚠  No users yet. Add one with: npm run users -- add <username>");

  if (!process.env.K_SERVICE) {
    // Local run (not Cloud Run)
    const ip = lanAddresses()[0];
    console.log(`Same Wi-Fi address: http://${ip ?? "localhost"}:${config.port}`);
    if (online) startTunnel();
  }
});
