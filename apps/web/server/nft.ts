// Server-only NFT discovery and metadata. Listing review checks current ownership independently.
import sepolia from "@/public/docs/sepolia.json";
import { deploymentFor, erc721Abi, MULTICALL3 } from "@market/protocol";
import { ContractFunctionRevertedError, createPublicClient, getAddress, http, parseAbiItem, type Address } from "viem";
import { safeUrl } from "./media";

const chainId = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 31337);
const rpcUrl = chainId === sepolia.chainId
  ? process.env.NEXT_PUBLIC_RPC_URL || "https://sepolia.gateway.tenderly.co"
  : process.env.RPC_URL ?? process.env.NEXT_PUBLIC_RPC_URL ?? deploymentFor(chainId, process.env.NEXT_PUBLIC_MARKET_RELEASE).rpcUrl;
export const client = createPublicClient({ transport: http(rpcUrl, { batch: true }) });

const ALCHEMY_NETWORK: Record<number, string> = { 1: "eth-mainnet", 11155111: "eth-sepolia" };
const alchemyBase = () => {
  const key = process.env.ALCHEMY_API_KEY;
  const net = ALCHEMY_NETWORK[chainId];
  return key && net ? `https://${net}.g.alchemy.com/nft/v3/${key}` : null;
};

export type TokenMeta = { name: string | null; image: string | null };
export type OwnedToken = { nft: Address; tokenId: string; name: string | null; collectionName: string | null; image: string | null };

const IPFS_GATEWAY = "https://ipfs.io/ipfs/";
/** ipfs:// and ar:// to https; data: and http(s) kept; anything else dropped. */
export function normalizeUri(u: string | null | undefined): string | null {
  if (!u) return null;
  const s = u.trim();
  if (s.startsWith("ipfs://")) return IPFS_GATEWAY + s.slice(7).replace(/^ipfs\//, "");
  if (s.startsWith("ar://")) return `https://arweave.net/${s.slice(5)}`;
  if (/^(https?:|data:)/i.test(s)) return s;
  return null;
}

async function fetchJson(url: string): Promise<unknown> {
  if (url.startsWith("data:")) {
    const comma = url.indexOf(",");
    const head = url.slice(5, comma);
    const body = url.slice(comma + 1);
    return JSON.parse(head.endsWith(";base64") ? Buffer.from(body, "base64").toString("utf8") : decodeURIComponent(body));
  }
  // tokenURI is chosen by whoever deployed the collection: never let it reach private networks
  // or redirect there (same guard as /api/media), and cap what we read.
  const safe = await safeUrl(url);
  if (!safe) throw new Error("blocked url");
  const r = await fetch(safe, { redirect: "error", signal: AbortSignal.timeout(8_000), next: { revalidate: 3600 } });
  if (!r.ok) throw new Error(String(r.status));
  const body = await r.arrayBuffer();
  if (body.byteLength > 1_000_000) throw new Error("metadata too large");
  return JSON.parse(new TextDecoder().decode(body));
}

/** Text from untrusted metadata, trimmed to a sane length. Rendered as text only. */
const text = (v: unknown, max = 120) => (typeof v === "string" ? v.slice(0, max) : null);

export async function tokenMeta(nft: Address, tokenId: bigint): Promise<TokenMeta> {
  const base = alchemyBase();
  if (base) {
    try {
      const r = await fetch(`${base}/getNFTMetadata?contractAddress=${nft}&tokenId=${tokenId}`, { next: { revalidate: 3600 } });
      if (r.ok) {
        const j = (await r.json()) as { name?: string; image?: { cachedUrl?: string; originalUrl?: string } };
        return { name: text(j.name), image: normalizeUri(j.image?.cachedUrl ?? j.image?.originalUrl) };
      }
    } catch {}
  }
  const uri = await client.readContract({ address: nft, abi: erc721Abi, functionName: "tokenURI", args: [tokenId] }).catch(() => null);
  return metaFromUri(uri);
}

/** Name and image from a tokenURI; nulls when it is missing, unreachable or malformed. */
async function metaFromUri(tokenUri: unknown): Promise<TokenMeta> {
  try {
    const uri = normalizeUri(typeof tokenUri === "string" ? tokenUri : null);
    if (!uri) return { name: null, image: null };
    const j = (await fetchJson(uri)) as { name?: unknown; image?: unknown; image_url?: unknown };
    return { name: text(j.name), image: normalizeUri(text(j.image, 100_000) ?? text(j.image_url, 100_000)) };
  } catch {
    return { name: null, image: null };
  }
}

// Batch expensive onchain renderers below the RPC gas limit.
const TOKEN_URIS_PER_CALL = 6;

const transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)");

// A wallet-wide scan uses the indexed recipient across ERC721 contracts. Explicit
// collection filters keep their original meaning for collection-specific callers.
export async function transfers(owner: Address, collections: Address[], before?: bigint) {
  if (!collections.length && chainId !== sepolia.chainId) throw new Error("Missing collections for onchain discovery");
  const found = new Map<Address, Set<bigint>>();
  if (chainId === 31337) {
    for (const address of collections) {
      const logs = await client.getLogs({ address, event: transfer, args: { to: owner }, fromBlock: 0n, strict: true });
      if (logs.length) found.set(address, new Set(logs.map((log) => log.args.tokenId)));
    }
    return { found, next: undefined };
  }
  const latest = before === undefined ? await client.getBlockNumber() : before - 1n;
  const recent = latest > 1199n ? latest - 1199n : 0n;
  const ranges = [{ fromBlock: recent, toBlock: latest }];
  const start = BigInt(sepolia.marketStartBlock);
  if (before === undefined && chainId === sepolia.chainId && start < recent) {
    ranges.push({ fromBlock: start, toBlock: start + 1199n < recent ? start + 1199n : recent - 1n });
  }

  let remaining = 48;
  const next = recent || undefined;
  for (const range of ranges) {
    const logs = await client.getLogs({
      address: collections.length ? collections : undefined, event: transfer, args: { to: owner }, strict: true, ...range,
    });
    for (const log of logs.reverse()) {
      const nft = getAddress(log.address);
      const ids = found.get(nft) ?? new Set<bigint>();
      if (ids.has(log.args.tokenId)) continue;
      ids.add(log.args.tokenId);
      found.set(nft, ids);
      if (--remaining === 0) return { found, next: range.fromBlock === recent ? log.blockNumber || undefined : next };
    }
  }
  return { found, next };
}

export async function ownedTokens(owner: Address, collections: Address[]): Promise<OwnedToken[]> {
  const base = alchemyBase();
  if (base) {
    const q = new URLSearchParams({ owner, withMetadata: "true", pageSize: "100" });
    for (const c of collections) q.append("contractAddresses[]", c);
    try {
      const r = await fetch(`${base}/getNFTsForOwner?${q}`, {
        cache: "no-store", signal: AbortSignal.timeout(4_000), redirect: "error",
      });
      if (r.ok) {
        const j = (await r.json()) as {
          ownedNfts: {
            contract: { address: string; name?: string; tokenType?: string };
            tokenType?: string; tokenId: string; name?: string; image?: { cachedUrl?: string; originalUrl?: string };
          }[];
        };
        const items = j.ownedNfts
          .filter((n) => (n.tokenType ?? n.contract.tokenType) === "ERC721")
          .map((n) => ({
            nft: getAddress(n.contract.address),
            tokenId: BigInt(n.tokenId).toString(),
            name: text(n.name),
            collectionName: text(n.contract.name),
            image: normalizeUri(n.image?.cachedUrl ?? n.image?.originalUrl),
          }));
        if (items.length || !collections.length) return items;
      }
    } catch {
      // A timeout or malformed provider response can still be served by bounded chain reads.
    }
  }

  return ownedFromTransfers(owner, (await transfers(owner, collections)).found);
}

export async function ownedFromTransfers(owner: Address, found: Map<Address, Set<bigint>>): Promise<OwnedToken[]> {
  const out: OwnedToken[] = [];
  for (const [nft, candidates] of found) {
    const ids = [...candidates];
    const [nameResult, ...owners] = (await client.multicall({
      multicallAddress: MULTICALL3,
      allowFailure: true,
      contracts: [
        { address: nft, abi: erc721Abi, functionName: "name" },
        ...ids.map((id) => ({ address: nft, abi: erc721Abi, functionName: "ownerOf", args: [id] }) as const),
      ] as never,
    })) as { status: "success" | "failure"; result?: unknown; error?: Error }[];
    const name = nameResult?.status === "success" ? text(nameResult.result) : null;
    // A burn can revert ownerOf. Multicall also reports RPC outages as individual failures.
    for (const read of owners) {
      if (read.status === "failure" && !(read.error?.cause instanceof ContractFunctionRevertedError)) {
        throw new Error("Ownership read failed");
      }
    }
    const held = ids.filter((_, i) => owners[i]?.status === "success" && getAddress(owners[i]!.result as string) === getAddress(owner));
    if (held.length === 0) continue;
    // tokenURIs through Multicall3, TOKEN_URIS_PER_CALL per call (one RPC round trip each, not one
    // per token); metadata documents are then read in parallel.
    const uris: { status: "success" | "failure"; result?: unknown }[] = [];
    for (let i = 0; i < held.length; i += TOKEN_URIS_PER_CALL) {
      uris.push(
        ...((await client.multicall({
          multicallAddress: MULTICALL3,
          allowFailure: true,
          contracts: held
            .slice(i, i + TOKEN_URIS_PER_CALL)
            .map((id) => ({ address: nft, abi: erc721Abi, functionName: "tokenURI", args: [id] }) as const) as never,
        })) as { status: "success" | "failure"; result?: unknown }[]),
      );
    }
    const metas = await Promise.all(uris.map((u) => metaFromUri(u.status === "success" ? u.result : null)));
    held.forEach((id, i) => out.push({ nft, tokenId: id.toString(), name: metas[i]!.name, collectionName: name, image: metas[i]!.image }));
  }
  return out;
}

/** Items and Owners for the collection header and table; null when unknown. */
export async function collectionCounts(nft: Address): Promise<{ items: number | null; owners: number | null }> {
  const base = alchemyBase();
  if (base) {
    try {
      const [meta, owners] = await Promise.all([
        fetch(`${base}/getContractMetadata?contractAddress=${nft}`, { next: { revalidate: 3600 } }).then((r) => r.json()),
        fetch(`${base}/getOwnersForContract?contractAddress=${nft}`, { next: { revalidate: 3600 } }).then((r) => r.json()),
      ]);
      const supply = Number((meta as { totalSupply?: string }).totalSupply);
      return { items: Number.isFinite(supply) ? supply : null, owners: (owners as { owners?: unknown[] }).owners?.length ?? null };
    } catch {}
  }
  const supply = await client.readContract({ address: nft, abi: erc721Abi, functionName: "totalSupply" }).catch(() => null);
  return { items: supply == null ? null : Number(supply), owners: null };
}

const firstTokenAbi = [{ type: "function", name: "tokenByIndex", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "uint256" }] }] as const;

/** A collection's image: the NFT API's collection image, else the image of its first token
 * (tokenByIndex(0) when enumerable, else token 1, then token 0). Null when none is found. */
export async function collectionImage(nft: Address): Promise<string | null> {
  const base = alchemyBase();
  if (base) {
    try {
      const r = await fetch(`${base}/getContractMetadata?contractAddress=${nft}`, { next: { revalidate: 3600 } });
      const j = (await r.json()) as { openSeaMetadata?: { imageUrl?: string } };
      const u = normalizeUri(j.openSeaMetadata?.imageUrl);
      if (u) return u;
    } catch {}
  }
  const first = await client.readContract({ address: nft, abi: firstTokenAbi, functionName: "tokenByIndex", args: [0n] }).catch(() => null);
  for (const id of first == null ? [1n, 0n] : [first]) {
    const m = await tokenMeta(nft, id);
    if (m.image) return m.image;
  }
  return null;
}
