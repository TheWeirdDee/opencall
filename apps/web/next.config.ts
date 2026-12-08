import type { NextConfig } from "next";

// Rewrites are resolved when the app is built, not when it starts: set API_INTERNAL_URL in the
// build environment (on Vercel, as a project environment variable) or /api/v1 points at localhost.
const api = (process.env.API_INTERNAL_URL ?? "http://localhost:4000").replace(/\/$/, "");
if (process.env.VERCEL && !process.env.API_INTERNAL_URL) {
  throw new Error("API_INTERNAL_URL must be set for a Vercel build: /api/v1 is proxied to it.");
}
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
  env: { NEXT_PUBLIC_WEB_RELEASE_SHA: process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.RELEASE_SHA ?? "development" },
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
      { source: "/:path((?!devnet/embed/|mainnet/embed/).*)", headers: [...security, { key: "Content-Security-Policy", value: csp("'none'") }, { key: "X-Frame-Options", value: "DENY" }] },
      // Only the read-only embed may be framed by other sites.
      { source: "/:network/embed/:id", headers: [...security, { key: "Content-Security-Policy", value: csp("*") }] },
    ];
  },
};

export default nextConfig;
