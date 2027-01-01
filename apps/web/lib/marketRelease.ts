import type { Address, PublicClient } from "viem";
import { native } from "@market/protocol";
import original from "../public/docs/sepolia.json";
import current from "../public/docs/sepolia-1.1.0.json";
import { ethereum, payout } from "./mainnet";

export const releases = payout ? [payout] : ethereum ? [ethereum, current, original] : [current, original];
type Deployment = native.NativeDeployment;
export function releaseManifest(d: Deployment) {
  return releases.find(({ chainId, contracts }) =>
    chainId === d.chainId &&
    contracts.Market.address.toLowerCase() === d.market.toLowerCase() &&
    contracts.Market.runtimeHash.toLowerCase() === d.runtimeHash.toLowerCase());
}
export const isV110 = (d: Deployment) => ["1.1.0", "1.0"].includes(releaseManifest(d)?.version ?? "");

export function fromManifest({ chainId, contracts: c, version }: typeof current): Deployment {
  const d = native.nativeDeployment(String(chainId), c.Market.address, c.Market.runtimeHash, {
    nftPolicy: native.optionalNativeIdentity(c.NFTPolicy.address, c.NFTPolicy.runtimeHash),
    nftListings: native.optionalNativeIdentity(c.NFTListings.address, c.NFTListings.runtimeHash),
  });
  return version === "1.0" ? { ...d, sellerPayout: true } : d;
}

// Receipt IDs restart at 2^160 on every Market. Old bookmarks must never
// silently resolve against the new deployment, even if the ID exists there.
export function marketRoute(configured: Deployment, path: string[]) {
  const active = releaseManifest(configured);
  if (configured.chainId === 1 || configured.sellerPayout || payout) {
    if (!active || (active.version === "1.0") !== !!configured.sellerPayout) throw new Error("No verified deployment matches this Market.");
    for (const [actual, expected] of [
      [configured.nftPolicy, active.contracts.NFTPolicy],
      [configured.nftListings, active.contracts.NFTListings],
    ] as const) {
      if (actual?.address.toLowerCase() !== expected.address.toLowerCase() ||
          actual.runtimeHash.toLowerCase() !== expected.runtimeHash.toLowerCase())
        throw new Error("NFT contracts do not match the Ethereum release.");
    }
  }
  const version = path[0];
  if (payout && ["receipt", "action", "a", "c"].includes(version ?? "")) throw new Error("This version requires an explicit Market URL.");
  if (version && /^\d+\.\d+(?:\.\d+)?$/.test(version)) {
    if (active?.version === version) return { d: configured, path: path.slice(1) };
    if (active === current && current.version === "1.1.0" && version === original.version)
      return { d: fromManifest(original), path: path.slice(1) };
    throw new Error("This version is not available on the selected network.");
  }
  const legacy = active === current && current.version === "1.1.0" && ["receipt", "action", "a", "c"].includes(version ?? "");
  return { d: legacy ? fromManifest(original) : configured, path };
}

export function marketPath(d: Deployment | undefined, href: string) {
  const release = d && releaseManifest(d);
  if (!release || !href.startsWith("/") || /^\/(docs|native-preview|1\.\d+(?:\.\d+)?)(\/|$)/.test(href)) return href;
  return "/" + release.version + (href === "/" ? "" : href);
}

export function marketIndex(d: Deployment) {
  const previous = releaseManifest(d) === original &&
    process.env.NEXT_PUBLIC_NATIVE_MARKET_ADDRESS?.toLowerCase() === current.contracts.Market.address.toLowerCase();
  return previous ? process.env.NEXT_PUBLIC_PREVIOUS_INDEXER_URL : process.env.NEXT_PUBLIC_INDEXER_URL;
}

// Direct ETH has different consequences than a deposit into Payments.
// An older Action can receive ETH from the current Market, and vice versa.
export async function knownAction(pub: PublicClient, d: Deployment, to: Address, block: bigint) {
  if (await native.registeredAction(pub, d, to, block)) return true;
  return otherMarketAction(pub, d, to, block);
}

export async function otherMarketAction(pub: PublicClient, d: Deployment, to: Address, block: bigint) {
  const selected = releaseManifest(d);
  const other = selected && releases.find(r => r.chainId === d.chainId && r !== selected && block >= BigInt(r.marketStartBlock));
  return !!other && native.registeredAction(pub, fromManifest(other), to, block);
}
