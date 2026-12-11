import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

/** This computer's own IPv4 addresses (Wi-Fi, USB, Docker): a phone opens the site at one of them while developing. */
const ownAddresses = Object.values(networkInterfaces())
  .flat()
  .flatMap((i) => (i && i.family === "IPv4" && !i.internal ? [i.address] : []));

const nextConfig: NextConfig = {
  // This folder is the project root (there's an unrelated package-lock.json higher up).
  turbopack: { root: __dirname },
  // Docker/Cloud Run builds a self-contained server (see Dockerfile).
  output: process.env.NEXT_STANDALONE ? "standalone" : undefined,
  poweredByHeader: false,
  // npm run dev only serves its scripts to localhost unless told otherwise: without these, a page opened from the phone
  // (the app's "Open on the web" uses the address the phone reaches this computer at) stays on "Loading…".
  // Tailscale Funnel and Cloudflare tunnel names too (see README). Changing this needs a dev server restart.
  allowedDevOrigins: [...ownAddresses, "*.ts.net", "**.ts.net", "*.trycloudflare.com"],
  // The "N" dev badge (npm run dev only) sat on top of the admin sidebar's user name.
  devIndicators: { position: "bottom-right" },
  // sharp is a native module: load it from node_modules at runtime instead of bundling it.
  serverExternalPackages: ["sharp"],
  async headers() {
    return [
      {
        source: "/admin/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
    ];
  },
};

export default nextConfig;
