// What a shared link or browser tab says about one Action. Display only, never used to trade.
import { erc721Abi, native } from "@market/protocol";
import { formatEther } from "viem";
import { deployment } from "@/lib/nativeDeployment";
import { marketRoute, releaseManifest } from "@/lib/marketRelease";
import { deliveryNftId } from "@/components/native/receiptSource";
import { client, tokenMeta } from "./nft";

export type Shared = { name: string; detail: string | null; price: string | null; image: string | null };

const firstReceipt = 1n << 160n;
const cache = new Map<string, { until: number; value: Promise<Shared | null> }>();

async function read(d: native.NativeDeployment, id: bigint): Promise<Shared | null> {
  const blockNumber = await native.nativeBlock(client, d);
  const address = await native.knownAction(client, d, id, blockNumber);
  const action = { address, abi: native.nativeActionAbi, blockNumber } as const;
  const [spec, text, [, ask]] = await Promise.all([
    client.readContract({ ...action, functionName: "spec" }),
    // Market 1.0.0 Actions have no published text.
    client.readContract({ ...action, functionName: "actionText" }).catch(() => null),
    client.readContract({ address: d.market, abi: native.nativeMarketAbi, functionName: "bestAsk", args: [id], blockNumber }),
  ]);
  const nftId = deliveryNftId(d, spec);
  const price = ask.orderId ? formatEther(ask.price + (nftId === undefined ? spec.valuePerUnit : 0n)) + " ETH" +
    (spec.supply > 1n ? " each" : "") : null;
  if (nftId === undefined) return { name: text?.[0] || "Action", detail: text?.[1] || null, price, image: null };
  const [meta, collection] = await Promise.all([
    tokenMeta(spec.target, nftId),
    client.readContract({ address: spec.target, abi: erc721Abi, functionName: "name" }).catch(() => ""),
  ]);
  return { name: meta.name || (collection || "NFT").slice(0, 80) + " #" + nftId, detail: null, price, image: meta.image };
}

export function sharedAction(path: string[]) {
  const { d, path: rest } = marketRoute(deployment(), path);
  const [route, key = ""] = rest;
  if (route !== "action" || rest.length !== 2 || !/^\d{1,49}$/.test(key)) return;
  const id = BigInt(key);
  if (!id || id >= firstReceipt) return;
  const version = releaseManifest(d)?.version;
  const load = () => {
    const at = d.market + ":" + id;
    const hit = cache.get(at);
    if (hit && hit.until > Date.now()) return hit.value;
    // A slow network must not hold up the page. The plain title is a fine fallback.
    const value = Promise.race([
      read(d, id), new Promise<never>((_, no) => setTimeout(() => no(new Error("Timed out")), 6_000)),
    ]).catch(() => {
      cache.delete(at);
      return null;
    });
    if (cache.size >= 256) cache.delete(cache.keys().next().value!);
    cache.set(at, { until: Date.now() + 60_000, value });
    return value;
  };
  return { load, image: "/api/share/" + (version ? version + "/" : "") + "action/" + id };
}
