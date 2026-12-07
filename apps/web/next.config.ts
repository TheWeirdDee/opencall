import type { NextConfig } from "next";

const api = (process.env.API_INTERNAL_URL ?? "http://localhost:4000").replace(/\/$/, "");
const faucet = "https://pm-amm-devnet.vercel.app";
const dev = process.env.NODE_ENV !== "production";

// The faucet is called from the browser because it limits claims per visitor address.
const csp = (frameAncestors: string) =>
  [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self' ${faucet}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${frameAncestors}`,
  ].join("; ");

const security = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  transpilePackages: ["@opencall/shared"],
  // Next 16.5 writes AGENTS.md into the app on `next dev`; this repo does not track it.
  agentRules: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${api}/api/v1/:path*` }];
  },
  async headers() {
    return [
      { source: "/:path*", headers: [...security, { key: "Content-Security-Policy", value: csp("'none'") }, { key: "X-Frame-Options", value: "DENY" }] },
      // Only the read-only embed may be framed by other sites.
      { source: "/:network/embed/:id", headers: [...security, { key: "Content-Security-Policy", value: csp("*") }] },
    ];
  },
};

export default nextConfig;
