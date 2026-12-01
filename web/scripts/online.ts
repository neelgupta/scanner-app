/**
 * npm run online: starts the server (next start) and a Cloudflare tunnel to it.
 * With CLOUDFLARE_TUNNEL_TOKEN + PUBLIC_URL in .env it uses your fixed named tunnel; otherwise a temporary
 * trycloudflare.com address that changes on every restart. (Not needed when Tailscale Funnel is set up.)
 */
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { config } from "../lib/config";

const port = String(process.env.PORT ?? config.port);
const children: ChildProcess[] = [];
const stopAll = () => {
  for (const c of children) c.kill();
  process.exit(0);
};
process.on("SIGINT", stopAll);
process.on("SIGTERM", stopAll);

const server = spawn(path.join("node_modules", ".bin", "next"), ["start", "-p", port], { stdio: "inherit" });
children.push(server);
server.on("exit", (code) => {
  console.error(`Server stopped (exit ${code}).`);
  stopAll();
});

function findCloudflared(): string {
  const candidates = [process.env.CLOUDFLARED_PATH, path.join(os.homedir(), "development", "cloudflared")];
  return candidates.find((p) => p && fs.existsSync(p)) ?? "cloudflared";
}

const bin = findCloudflared();
const token = process.env.CLOUDFLARE_TUNNEL_TOKEN?.trim();
const publicUrl = process.env.PUBLIC_URL?.trim().replace(/\/+$/, "") ?? "";
// A named tunnel's token goes in the environment (TUNNEL_TOKEN), not the command line, so it isn't visible in `ps`.
const tunnel = token
  ? spawn(bin, ["tunnel", "--no-autoupdate", "run"], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, TUNNEL_TOKEN: token } })
  : spawn(bin, ["tunnel", "--no-autoupdate", "--url", `http://localhost:${port}`], { stdio: ["ignore", "pipe", "pipe"] });
children.push(tunnel);

let announced = false;
const onOutput = (chunk: Buffer) => {
  const text = chunk.toString();
  if (announced) return;
  if (token && /Registered tunnel connection/.test(text)) {
    announced = true;
    console.log(`\n🌐 Public address (fixed): ${publicUrl || "(set PUBLIC_URL in .env)"}\n`);
  }
  const quick = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (!token && quick) {
    announced = true;
    console.log(`\n🌐 Temporary public address (changes on every restart): ${quick[0]}\n`);
  }
};
tunnel.stdout?.on("data", onOutput);
tunnel.stderr?.on("data", onOutput);
tunnel.on("error", () => console.error(`✗ Couldn't start cloudflared (${bin}).`));
