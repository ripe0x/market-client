"use client";

import { demo } from "@/lib/localDemo";
import { queryOptions, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { native } from "@market/protocol";
import {
  type Address, type Hex, ContractFunctionRevertedError, ContractFunctionZeroDataError,
  isAddressEqual, formatEther, zeroAddress,
} from "viem";
import { marketIndex, releases } from "@/lib/marketRelease";
import { CHAIN_ID } from "@/lib/env";
import { marketView, sharedViews } from "@/lib/marketView";
import { readSource } from "./readViews";
import { useMarket } from "./useMarket";

type Order = { maker: Address; quantity: string; price: string; minNetPerUnit: string; orderId: string };
export type Item = {
  id: string;
  address: Address;
  issuer: Address;
  name?: string | null;
  description?: string | null;
  target: Address;
  selector: Hex;
  collection: Address | null;
  tokenId: string | null;
  supply: string;
  totalSupply: string;
  maxUnits: string;
  consumable: boolean;
  deadline: string;
  valuePerUnit: string;
  policy: Address;
  live: boolean;
  balance: string;
  asks: Order[];
  bids: Order[];
};
export type Portfolio = {
  received?: string;
  nfts: string;
  liveActions: string;
  escrowWei: string;
  releaseWei: string;
  lastWithdrawal: { to: Address; amount: string; tx: Hex; timestamp: string } | null;
};
export type V1 = {
  portfolio?: Portfolio;
  chainId: number;
  market: Address;
  block: string;
  timestamp: string;
  credit: string;
  items: Item[];
  receipts: Array<{
    id: string;
    actionId: string;
    name?: string | null;
    collection?: Address | null;
    tokenId?: string | null;
    holder: Address;
    beneficiary: Address;
    quantity: string;
    resultHash: Hex;
    claimed: boolean;
    balance: string;
  }>;
  activityComplete?: boolean;
  activity: Array<{
    position?: string;
    net?: string | null;
    name?: string | null;
    issuer?: Address | null;
    collection?: Address | null;
    tokenId?: string | null;
    id: string;
    kind: string;
    from: Address;
    to: Address;
    quantity: string;
    amount: string;
    tx: Hex;
    timestamp: string;
  }>;
  next: number | null;
};
type Collections = {
  chainId: number;
  market: Address;
  block?: string;
  items: Array<{ collection: Address; count: number; listed?: number }>;
  next: number | null;
};

export const amount = (n: string | bigint) => formatEther(BigInt(n)) + " ETH";
export const short = (s: string) => (s === zeroAddress ? "" : s.slice(0, 6) + "…" + s.slice(-4));
export function actionLabel(address: Address) {
  const label = demo?.listings.find(item => item.address.toLowerCase() === address.toLowerCase());
  if (label) return label.label;
  for (const release of releases) {
    if (CHAIN_ID !== release.chainId) continue;
    const label = Object.entries(release.contracts).find(([, c]) => c.address.toLowerCase() === address.toLowerCase());
    if (label) return label[0];
  }
  return "Action " + short(address);
}

type Reader = Pick<ReturnType<typeof useMarket>, "pub" | "d">;

// Older Markets have neither the named creation methods nor the Action text reader.
// Probe once per verified deployment, independently of order and wallet refreshes.
export function useActionTextSupport({ pub, d }: Reader, verifiedBlock?: bigint, enabled = true) {
  return useQuery({
    enabled,
    queryKey: ["action-text-support", d.chainId, d.market, d.runtimeHash],
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      if (sharedViews(d)) return true; // The pinned 1.1.0 release supports named issuance.
      const blockNumber = verifiedBlock ?? await native.nativeBlock(pub, d);
      try {
        const [name, description] = await pub.readContract({
          address: d.market, abi: native.nativeMarketAbi, functionName: "actionTextLimits", blockNumber,
        });
        return name === BigInt(native.actionTextLimits.name) && description === BigInt(native.actionTextLimits.description);
      } catch (error) {
        // A missing method is permanent. Leave transient RPC errors eligible for a later probe.
        if (error instanceof Error && (error.cause instanceof ContractFunctionRevertedError ||
          error.cause instanceof ContractFunctionZeroDataError)) return false;
        throw error;
      }
    },
  });
}

// Immutable Action text and receipt metadata share a single server read.
export function usePublicSource(ctx: Reader, id?: bigint) {
  const { d } = ctx;
  return useQuery({
    queryKey: ["public-source", d.chainId, d.market, d.runtimeHash, id?.toString()],
    enabled: !!id && !!sharedViews(d),
    staleTime: Infinity,
    retry: 1,
    queryFn: () => marketView(d, "source/" + id, () => readSource(ctx, id!)),
  }).data;
}

// Only pass an ID from a verified onchain Action or receipt. Display text is independent
// of order simulation and can't replace the invocation, issuer or target shown to buyers.
export function useActionText(ctx: Reader, id?: bigint, blockNumber?: bigint) {
  const { pub, d } = ctx;
  const source = usePublicSource(ctx, id);
  const supported = useActionTextSupport(ctx, blockNumber, !!id && blockNumber !== undefined);
  const local = useQuery({
    queryKey: ["action-text", d.chainId, d.market, d.runtimeHash, id?.toString()],
    enabled: !sharedViews(d) && !!supported.data && !!id && blockNumber !== undefined,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      const [name, description] = await pub.readContract({
        address: native.actionAddress(id!), abi: native.nativeActionAbi, functionName: "actionText", blockNumber,
      });
      if (!name) return null;
      native.validateActionText({ name, description });
      return { name, description };
    },
  }).data;
  return sharedViews(d) ? source?.text : local;
}
export const receiptStart = 1n << 160n;
export const hrefFor = (id: string) => (BigInt(id) >= receiptStart ? "/receipt/" : "/action/") + id;
export const when = (n: string) =>
  BigInt(n) > 8640000000000n ? n + " Unix seconds" : new Date(Number(n) * 1000).toLocaleString();

export async function read<T>(d: native.NativeDeployment, path: string, signal: AbortSignal): Promise<T> {
  const INDEXER_URL = marketIndex(d);
  if (!INDEXER_URL) {
    console.error("NEXT_PUBLIC_INDEXER_URL is not set.");
    throw new Error("Market data is temporarily unavailable.");
  }
  // A pending fetch also blocks React Query's next poll. Bound the body read as well.
  const timeout = AbortSignal.timeout(6_000);
  const request = AbortSignal.any([signal, timeout]);
  try {
    const r = await fetch(INDEXER_URL.replace(/\/$/, "") + "/v1" + path, { signal: request, cache: "no-store" });
    if (!r.ok) throw new Error("Index returned " + r.status);
    return await r.json();
  } catch (cause) {
    if (signal.aborted) throw cause;
    throw new Error("Market data is temporarily unavailable.", { cause });
  }
}

// Polling an index that has never answered puts the query back to pending. Keep reporting the
// outage between attempts instead of alternating with a loading message.
export const unavailable = (q: { data: unknown; failureCount: number; errorUpdateCount: number }) =>
  q.data === undefined && (q.failureCount > 0 || q.errorUpdateCount > 0);
function misconfigured(page: { chainId: number; market: Address }) {
  console.error("The indexer is tracking a different Market.", page.chainId, page.market);
  return new Error("Market data is temporarily unavailable.");
}
const pageSize = 24;
export function useBook(filter: Record<string, string>, results: "items" | "activity" | "receipts", poll: number | false = 8000) {
  const { d } = useMarket();
  const params = new URLSearchParams({ ...filter, part: results }).toString();
  return useInfiniteQuery({
    queryKey: ["market-v1", d.chainId, d.market, params, results],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      const page = await read<V1>(d, "?limit=" + pageSize + "&offset=" + pageParam + "&" + params, signal);
      if (page.chainId !== d.chainId || !isAddressEqual(page.market, d.market))
        throw misconfigured(page);
      return page;
    },
    // The index paginates events, receipts, and Actions together. A full event
    // history alone must not add empty pages to the Actions tab.
    getNextPageParam: (page) =>
      !page.activityComplete && page[results].length < pageSize ? undefined : page.next ?? undefined,
    refetchInterval: poll,
    retry: 1,
  });
}
export function useCollections(enabled = true) {
  const { d } = useMarket();
  return useInfiniteQuery({
    queryKey: ["market-v1", d.chainId, d.market, "collections"],
    enabled,
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      const page = await read<Collections>(d, "/collections?limit=40&offset=" + pageParam, signal);
      if (page.chainId !== d.chainId || !isAddressEqual(page.market, d.market))
        throw misconfigured(page);
      return page;
    },
    getNextPageParam: (page) => page.next ?? undefined,
    retry: 1,
    staleTime: 20_000,
  });
}
export function tokenOptions(collection: Address | null, id: string | null) {
  return queryOptions({
    queryKey: ["token", collection, id],
    enabled: !!collection,
    staleTime: 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const url =
        id === null ? "/api/nfts/collection?nft=" + collection : "/api/nfts/token?nft=" + collection + "&id=" + id;
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error("Metadata unavailable");
      return (await response.json()) as { name?: string; image?: string };
    },
  });
}

export function useToken(collection: Address | null, id: string | null) {
  return useQuery(tokenOptions(collection, id));
}
