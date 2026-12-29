import type { Address, PublicClient } from "viem";
import { native } from "@market/protocol";
import original from "../public/docs/sepolia.json";
import current from "../public/docs/sepolia-1.1.0.json";

export const releases = [current, original];
type Deployment = native.NativeDeployment;
export function releaseManifest(d: Deployment) {
  return releases.find(({ chainId, contracts }) =>
    chainId === d.chainId &&
    contracts.Market.address.toLowerCase() === d.market.toLowerCase() &&
    contracts.Market.runtimeHash.toLowerCase() === d.runtimeHash.toLowerCase());
}
export const isV110 = (d: Deployment) => releaseManifest(d) === current;

export function fromManifest({ chainId, contracts: c }: typeof current): Deployment {
  return native.nativeDeployment(String(chainId), c.Market.address, c.Market.runtimeHash, {
    nftPolicy: native.optionalNativeIdentity(c.NFTPolicy.address, c.NFTPolicy.runtimeHash),
    nftListings: native.optionalNativeIdentity(c.NFTListings.address, c.NFTListings.runtimeHash),
  });
}

// Receipt IDs restart at 2^160 on every Market. Old bookmarks must never
// silently resolve against the new deployment, even if the ID exists there.
export function marketRoute(configured: Deployment, path: string[]) {
  const selected = releases.find(m => m.version === path[0]);
  if (!isV110(configured)) {
    if (selected && releaseManifest(configured) !== selected)
      throw new Error("This version is not available on the selected network.");
    return { d: configured, path: selected ? path.slice(1) : path };
  }
  const legacy = selected === original || (!selected && ["receipt","action","a","c"].includes(path[0] ?? ""));
  return { d: legacy ? fromManifest(original) : configured, path: selected ? path.slice(1) : path };
}

export function marketPath(d: Deployment | undefined, href: string) {
  const release = d && releaseManifest(d);
  if (!release || !href.startsWith("/") || /^\/(docs|native-preview|1\.\d+\.\d+)(\/|$)/.test(href)) return href;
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
  const other = selected && releases.find(r => r !== selected && block >= BigInt(r.marketStartBlock));
  return !!other && native.registeredAction(pub, fromManifest(other), to, block);
}
