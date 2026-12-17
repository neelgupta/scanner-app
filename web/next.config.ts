import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // This folder is the project root (there's an unrelated package-lock.json higher up).
  turbopack: { root: __dirname },
  // Docker/Cloud Run builds a self-contained server (see Dockerfile).
  output: process.env.NEXT_STANDALONE ? "standalone" : undefined,
  poweredByHeader: false,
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
          // Not "no-referrer": Google's sign-in button needs to see which site it's on (the origin only, no path).
          { key: "Referrer-Policy", value: "strict-origin" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
    ];
  },
};

export default nextConfig;
