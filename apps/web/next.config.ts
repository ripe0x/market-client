import type { NextConfig } from "next";

// Security headers that do not depend on a per-request nonce live here; the CSP (which needs a
// nonce) is set in middleware.ts. See PLAN.md §8.
// The Base Account wallet connector in @wagmi/connectors does `await import('@base-org/account')`,
// which drags in @coinbase/cdp-sdk and a tree of optional x402/solana payment deps that aren't
// installed. We only use the injected wallet (DECISIONS D32) and never call that connector, so stub
// the package to an empty module; the dynamic import resolves and nothing in it ever runs.
const STUB = "./stubs/empty.ts";

const nextConfig: NextConfig = {
  // A separate build dir lets a test build run beside a served build without replacing it.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  transpilePackages: ["@market/protocol"],
  reactStrictMode: true,
  // Don't auto-generate AGENTS.md; this repo manages its own agent docs.
  agentRules: false,
  turbopack: {
    resolveAlias: { "@base-org/account": STUB },
  },
  webpack(config) {
    config.resolve.alias = {
      ...config.resolve.alias,
      "@base-org/account": false,
    };
    return config;
  },
  async redirects() {
    return process.env.CONTEXT === "deploy-preview"
      ? [{ source: "/listing-preview", destination: "/1.1.0/action/760319277845961842349301439974281224546740709524", permanent: false }]
      : [];
  },
  async rewrites() {
    if (process.env.NEXT_PUBLIC_CHAIN_ID !== "11155111") return [];
    return [
      { source: "/api/sepolia/v1", destination: "https://sepolia.market.ripe.wtf/api/sepolia/v1" },
      { source: "/api/sepolia/v1/collections", destination: "https://sepolia.market.ripe.wtf/api/sepolia/v1/collections" },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
