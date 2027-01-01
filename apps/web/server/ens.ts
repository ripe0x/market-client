import { createPublicClient, getAddress, type Address } from "viem";
import { publicRpc } from "../lib/publicRpc";
import { mainnet } from "viem/chains";

// ENS lives on Ethereum mainnet whatever chain the app trades on. Reverse records are read through
// the Universal Resolver, which also checks the name resolves forward to the same address, and
// concurrent lookups share one multicall.
const client = createPublicClient({
  chain: mainnet,
  transport: publicRpc(1, process.env.ENS_RPC_URL ?? "https://mainnet.gateway.tenderly.co", { batch: true }),
  batch: { multicall: true },
});

// ponytail: per-process memory cache; a shared store if several server instances need one view.
const cache = new Map<Address, { name: string | null; until: number }>();
const HIT_MS = 6 * 3600_000;
const MISS_MS = 3600_000;
const MAX = 20_000;

/** The primary ENS name of each address, or null. A lookup that fails is null and not cached. */
export async function ensNames(addresses: Address[]): Promise<Record<string, string | null>> {
  const now = Date.now();
  const out: Record<string, string | null> = {};
  await Promise.all(
    addresses.map(async (raw) => {
      const a = getAddress(raw);
      const hit = cache.get(a);
      if (hit && hit.until > now) return void (out[a] = hit.name);
      try {
        const name = await client.getEnsName({ address: a });
        if (cache.size >= MAX) cache.delete(cache.keys().next().value!);
        cache.set(a, { name, until: now + (name ? HIT_MS : MISS_MS) });
        out[a] = name;
      } catch {
        out[a] = null;
      }
    }),
  );
  return out;
}
