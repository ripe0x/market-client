import type { native } from "@market/protocol";
import { ethereum, rehearsal } from "./mainnet";

export function sharedViews(d: native.NativeDeployment) {
  return d.chainId === 1 && !rehearsal && ethereum &&
    ethereum.contracts.Market.address.toLowerCase() === d.market.toLowerCase() &&
    ethereum.contracts.Market.runtimeHash.toLowerCase() === d.runtimeHash.toLowerCase();
}

// Only passive queries use the API. Transaction preparation and simulation use
// the wallet's public client and never receive a cached plan from this route.
export async function marketView<T>(d: native.NativeDeployment, path: string, local: () => Promise<T>): Promise<T> {
  if (!sharedViews(d)) return local();
  const response = await fetch("/api/mainnet/read/" + path, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) {
    if (response.status === 429 || response.status === 503)
      throw Object.assign(new Error("Market data is temporarily unavailable."), { status: 429 });
    if (response.status === 404) throw new Error("No matching record on this Market.");
    throw new Error("Couldn’t read this Market record.");
  }
  const data = JSON.parse(await response.text(), (_, v) =>
    v && typeof v === "object" && typeof v.$bigint === "string" ? BigInt(v.$bigint) : v);
  if (data.chainId !== d.chainId || data.market.toLowerCase() !== d.market.toLowerCase() ||
      data.path !== path || !("value" in data))
    throw new Error("The response belongs to a different Market or request.");
  return data.value;
}
