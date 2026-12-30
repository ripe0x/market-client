import { canUseBackup, CHAIN_ID, publicNode, RPC_URL_OVERRIDE, sepoliaRpc } from "./lib/env";
import { NextResponse, type NextRequest } from "next/server";

// Nonce-based Content-Security-Policy (PLAN.md §8). The nonce is generated per request, passed to
// Next via a request header (Next stamps it onto its own <script> tags) and echoed in the CSP
// response header. Everything else is 'self'; only the hosts we actually talk to are allowed in
// connect-src.
const origin = (url: string | undefined): string | null => {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

export function middleware(request: NextRequest) {
  // Temporary docs-only state (NEXT_PUBLIC_DOCS_ONLY): every page but the docs and the site icons
  // redirects to /docs.
  const path = request.nextUrl.pathname;
  if (process.env.NEXT_PUBLIC_DOCS_ONLY === "1" && !/^\/(docs|icon|apple-icon|opengraph-image)(\/|\.|$)/.test(path)) {
    return NextResponse.redirect(new URL("/docs", request.url));
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV !== "production";
  const wc = Boolean(process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID);

  const connect = [
    "'self'",
    origin(process.env.NEXT_PUBLIC_INDEXER_URL),
    origin(process.env.NEXT_PUBLIC_PREVIOUS_INDEXER_URL),
    origin(process.env.NEXT_PUBLIC_RPC_URL),
    "https://*.gateway.tenderly.co",
    canUseBackup(CHAIN_ID, RPC_URL_OVERRIDE ?? sepoliaRpc) ? publicNode : null,
    dev ? "http://127.0.0.1:*" : null,
    dev ? "ws://127.0.0.1:*" : null,
    dev ? "ws://localhost:*" : null,
    // WalletConnect (Reown relay, AppKit config and pulse) and the Coinbase Wallet SDK, only when a
    // project id is configured, since only then are those wallets offered (DECISIONS D32).
    ...(wc
      ? [
          "wss://relay.walletconnect.com",
          "wss://relay.walletconnect.org",
          "https://*.walletconnect.com",
          "https://*.walletconnect.org",
          "https://*.web3modal.org",
          "https://*.reown.com",
          "https://*.coinbase.com",
          "wss://www.walletlink.org",
        ]
      : []),
  ].filter(Boolean);
  // Wallet icons and fonts in the WalletConnect modal.
  const wcAssets = wc ? " https://*.walletconnect.com https://*.walletconnect.org https://*.web3modal.org https://*.reown.com" : "";

  const script = dev
    ? `'self' 'nonce-${nonce}' 'unsafe-eval'`
    : `'self' 'nonce-${nonce}' 'strict-dynamic'`;

  const csp = [
    `default-src 'self'`,
    `base-uri 'self'`,
    `script-src ${script}`,
    // next/font and RainbowKit inject stylesheets; style hashes are unstable so inline is allowed.
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob:${wcAssets}`,
    `media-src 'self'`,
    `font-src 'self'${wcAssets}`,
    `connect-src ${connect.join(" ")}`,
    `frame-src 'self'${wc ? " https://verify.walletconnect.com https://verify.walletconnect.org" : ""}`,
    `frame-ancestors 'none'`,
    `form-action 'self'`,
    `object-src 'none'`,
  ].join("; ");

  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);

  const v1 = process.env.NEXT_PUBLIC_MARKET_V1 === "1" &&
    !/^\/(v1|docs|native-preview|icon|apple-icon|opengraph-image)(\/|\.|$)/.test(path);
  const url = request.nextUrl.clone();
  url.pathname = "/v1" + (path === "/" ? "" : path);
  const response = v1 ? NextResponse.rewrite(url, { request: { headers } }) : NextResponse.next({ request: { headers } });
  response.headers.set("content-security-policy", csp);
  return response;
}

export const config = {
  // Skip Next internals (static assets, image optimizer, HMR) and the favicon; CSP matters on
  // documents, API routes and pages. Running on _next/* would also break the dev HMR socket.
  // API routes set their own headers: /api/media serves untrusted media with a sandbox CSP that the
  // page CSP must not replace.
  matcher: [{ source: "/((?!_next/|api/|favicon.ico).*)" }],
};
