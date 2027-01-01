// Public runtime config. NEXT_PUBLIC_* values are inlined at build; everything here is safe for the
// browser. Keys and server RPC live in server-only route handlers the lead adds later (PLAN.md §11).

export const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? "31337");

/** Override for the browser RPC; falls back to the deployment's rpcUrl (Tenderly / local Anvil). */
export const RPC_URL_OVERRIDE = process.env.NEXT_PUBLIC_RPC_URL || undefined;

/** Temporary pre-launch state: the site shows only the docs. Header search, links and the wallet
 * button are hidden, and middleware redirects every other page to /docs. */
export const DOCS_ONLY = process.env.NEXT_PUBLIC_DOCS_ONLY === "1";

export const INDEXER_URL = process.env.NEXT_PUBLIC_INDEXER_URL || "";

export const WALLETCONNECT_PROJECT_ID = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || "";

/** The local Artwork reserved-action example address. Deployed per local chain start (its address
 * is written to `.local-chain.json`), so the dev/e2e runner passes it here; absent in production. */
export const ARTWORK_ADDRESS = process.env.NEXT_PUBLIC_ARTWORK || undefined;

/** Release selection is independent of chain; production defaults to verified legacy. */
export const RELEASE_ID = process.env.NEXT_PUBLIC_MARKET_RELEASE || undefined;
export const LEGACY_MARKET_URL = process.env.NEXT_PUBLIC_LEGACY_MARKET_URL || "https://ripe-market-v1.netlify.app/positions";

/** Seed collections for collection-scoped holdings queries. Ethereum and Sepolia Sell search the whole wallet. */
export const SEED_COLLECTIONS = (process.env.NEXT_PUBLIC_COLLECTIONS ?? "").split(",").map((a) => a.trim()).filter(Boolean);

/** Indexed collections plus seeded ones, deduplicated case-insensitively. */
export function holdingCollections(indexed: { address: string }[]): string[] {
  const seen = new Set<string>();
  return [...indexed.map((c) => c.address), ...SEED_COLLECTIONS].filter((a) => !seen.has(a.toLowerCase()) && !!seen.add(a.toLowerCase()));
}

// Default for the Sepolia deployment manifests when no RPC override is set.
export const sepoliaRpc = "https://sepolia.gateway.tenderly.co";
export const mainnetRpc = "https://mainnet.gateway.tenderly.co";
export function backupRpcs(chainId: number, url?: string): string[] {
  if (chainId === 1 && url === mainnetRpc)
    return ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"];
  if (chainId === 11155111 && (url === "https://gateway.tenderly.co/public/sepolia" || url === sepoliaRpc))
    return ["https://ethereum-sepolia-rpc.publicnode.com"];
  return [];
}
