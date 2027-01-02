import { payout } from "@/lib/mainnet";
// Server-only NFT discovery and metadata. Listing review checks current ownership independently.
import current from "@/public/docs/sepolia-1.0.json";
const sepolia = payout?.chainId === 11155111 ? payout : current;
import { deploymentFor, erc721Abi, MULTICALL3 } from "@market/protocol";
import { ContractFunctionRevertedError, createPublicClient, getAddress, isAddress, parseAbiItem, type Address } from "viem";
import { sepoliaRpc } from "../lib/env";
import { publicRpc } from "../lib/publicRpc";
import { safeUrl } from "./media";
import { ETHERSCAN_ROWS, received, type Row } from "./received";

const chainId = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 31337);
const rpcUrl = chainId === sepolia.chainId
  ? process.env.NEXT_PUBLIC_RPC_URL || sepoliaRpc
  : process.env.RPC_URL ?? process.env.NEXT_PUBLIC_RPC_URL ?? deploymentFor(chainId, process.env.NEXT_PUBLIC_MARKET_RELEASE).rpcUrl;
export const client = createPublicClient({ transport: publicRpc(chainId, rpcUrl, { batch: true }) });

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
async function transfers(owner: Address, collections: Address[], before?: bigint) {
  if (!collections.length && chainId !== 1 && chainId !== sepolia.chainId) throw new Error("Missing collections for onchain discovery");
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

// Etherscan's free ERC721 transfer list covers a wallet's whole history, unlike the log scan.
async function indexedTransfers(owner: Address, collections: Address[], before?: bigint) {
  const key = process.env.ETHERSCAN_API_KEY;
  if (!key || !ALCHEMY_NETWORK[chainId] || collections.length > 1) throw new Error("No transfer index for this query");
  const q = new URLSearchParams({
    chainid: String(chainId), module: "account", action: "tokennfttx", address: owner,
    page: "1", offset: String(ETHERSCAN_ROWS), sort: "desc", apikey: key,
  });
  if (collections[0]) q.set("contractaddress", collections[0]);
  if (before !== undefined) q.set("endblock", String(before - 1n));
  const r = await fetch(`https://api.etherscan.io/v2/api?${q}`, {
    cache: "no-store", signal: AbortSignal.timeout(6_000), redirect: "error",
  });
  if (!r.ok) throw new Error("Transfer index unavailable");
  const data = (await r.json()) as { status?: unknown; message?: unknown; result?: unknown };
  if (!Array.isArray(data.result) || (data.status !== "1" && data.message !== "No transactions found")) {
    throw new Error("Transfer index unavailable");
  }
  return received(data.result as Row[], owner, data.result.length >= ETHERSCAN_ROWS);
}

type Holdings = { items: OwnedToken[]; pageKey?: string; before?: bigint; fromTransfers?: boolean };
export function validPageKey(key: unknown): key is string {
  return typeof key === "string" && /^[!-~]{1,256}$/.test(key);
}

// Only the wallet inventory uses Alchemy. A cursor belongs to this query and
// cannot be translated into a block number if the provider is unavailable.
async function indexedHoldings(owner: Address, collections: Address[], pageKey?: string): Promise<Holdings> {
  const base = alchemyBase();
  if (!base || collections.length > 45) throw new Error("No NFT index for this query");
  const q = new URLSearchParams({ owner, withMetadata: "true", pageSize: "100", orderBy: "transferTime" });
  for (const c of collections) q.append("contractAddresses[]", c);
  if (pageKey) q.set("pageKey", pageKey);
  const r = await fetch(`${base}/getNFTsForOwner?${q}`, {
    cache: "no-store", signal: AbortSignal.timeout(6_000), redirect: "error",
  });
  if (!r.ok) throw new Error("NFT index unavailable");
  const data = (await r.json()) as {
    pageKey?: string;
    ownedNfts: {
      contract: { address: string; name?: string; tokenType?: string };
      tokenType?: string; tokenId: string; name?: string; image?: { cachedUrl?: string; originalUrl?: string };
    }[];
  };
  if (data.pageKey != null && (!validPageKey(data.pageKey) || data.pageKey === pageKey)) {
    throw new Error("Invalid NFT index cursor");
  }
  const items: OwnedToken[] = [];
  for (const n of data.ownedNfts) {
    if ((n.tokenType ?? n.contract?.tokenType) !== "ERC721" || !isAddress(n.contract?.address) ||
        typeof n.tokenId !== "string" || !/^\d{1,78}$/.test(n.tokenId) || BigInt(n.tokenId) >= 2n ** 256n) continue;
    const nft = getAddress(n.contract.address);
    if (collections.length && !collections.includes(nft)) continue;
    items.push({
      nft,
      tokenId: BigInt(n.tokenId).toString(),
      name: text(n.name),
      collectionName: text(n.contract.name),
      image: normalizeUri(text(n.image?.cachedUrl ?? n.image?.originalUrl, 100_000)),
    });
  }
  return { items, pageKey: data.pageKey };
}

export async function ownedTokens(owner: Address, collections: Address[], before?: bigint, pageKey?: string): Promise<Holdings> {
  if (pageKey) return indexedHoldings(owner, collections, pageKey);
  const scan = async (): Promise<Holdings> => {
    const index = await indexedTransfers(owner, collections, before).catch(() => null);
    if (index) return { items: await ownedFromTransfers(owner, index.found), before: index.next };
    const { found, next } = await transfers(owner, collections, before);
    return { items: await ownedFromTransfers(owner, found), before: next, fromTransfers: true };
  };
  if (before || !alchemyBase() || collections.length > 45) return scan();
  if (collections.length || chainId !== sepolia.chainId) {
    const result = await indexedHoldings(owner, collections).catch(() => null);
    return result && (result.items.length || result.pageKey) ? result : scan();
  }
  // Include fresh mints before indexing and retain the launch prints on page one.
  const [index, recent] = await Promise.allSettled([indexedHoldings(owner, collections), scan()]);
  if (index.status === "rejected") {
    if (recent.status === "rejected") throw new Error("Holdings unavailable");
    return recent.value;
  }
  if (recent.status === "rejected") return index.value;
  const items = new Map<string, OwnedToken>();
  for (const t of [...recent.value.items, ...index.value.items]) {
    const key = t.nft + ":" + t.tokenId;
    if (!items.has(key)) items.set(key, t);
  }
  return { items: [...items.values()], pageKey: index.value.pageKey };
}

async function ownedFromTransfers(owner: Address, found: Map<Address, Set<bigint>>): Promise<OwnedToken[]> {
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
  const supply = await client.readContract({ address: nft, abi: erc721Abi, functionName: "totalSupply" }).catch(() => null);
  return { items: supply == null ? null : Number(supply), owners: null };
}

const firstTokenAbi = [{ type: "function", name: "tokenByIndex", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "uint256" }] }] as const;

/** A collection's image: the image of its first token
 * (tokenByIndex(0) when enumerable, else token 1, then token 0). Null when none is found. */
export async function collectionImage(nft: Address): Promise<string | null> {
  const first = await client.readContract({ address: nft, abi: firstTokenAbi, functionName: "tokenByIndex", args: [0n] }).catch(() => null);
  for (const id of first == null ? [1n, 0n] : [first]) {
    const m = await tokenMeta(nft, id);
    if (m.image) return m.image;
  }
  return null;
}
