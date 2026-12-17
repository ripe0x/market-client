import { readFileSync } from "node:fs";
import { native } from "@market/protocol";
import { createPublicClient, getAddress, http, parseEther, type Address } from "viem";
import { foundry } from "viem/chains";
import { expect, it } from "vitest";

type IndexedOrder = { maker: Address; quantity: string; price: string; orderId: string; minNetPerUnit: string };
type Page = {
  chainId: number; market: Address; block: string; credit: string; next: number | null;
  items: Array<{ id: string; collection: Address | null; tokenId: string | null; live: boolean;
    balance: string; totalSupply: string; asks: IndexedOrder[]; bids: IndexedOrder[] }>;
  receipts: Array<{ id: string; actionId: string; holder: Address; claimed: boolean; balance: string }>;
  activity: Array<{ id: string; kind: string; amount: string }>;
};
const manifest = process.env.MARKET_NATIVE_LOCAL_MANIFEST;
const server = process.env.V1_INDEXER_URL;

// Read the exact chain produced by test/native-local.test.ts including its LocalNFT case.
// No mutation, fixed API responses or generated histories.
it.skipIf(!manifest || !server)("reconciles the V1 index with the native local wallet fixture", async () => {
  const m = JSON.parse(readFileSync(manifest!, "utf8"));
  const market = getAddress(m.contracts.Market.address);
  const account = getAddress(m.incomeOwner);
  const rateOwner = getAddress(m.rateOwner);
  const pub = createPublicClient({ chain: foundry, transport: http("http://127.0.0.1:18545") });
  expect(await pub.getChainId()).toBe(31337);
  const blockNumber = await pub.getBlockNumber({ cacheTime: 0 });
  const api = async (suffix: string): Promise<Page> => {
    const res = await fetch(server + "/v1" + suffix);
    if (!res.ok) throw new Error(`${suffix} returned ${res.status}: ${await res.text()}`);
    return await res.json() as Page;
  };
  await expect.poll(async () => {
    try { return BigInt((await api("?limit=1")).block); } catch { return -1n; }
  }, { timeout: 30_000, interval: 400 }).toBeGreaterThanOrEqual(blockNumber);

  const mine = await api(`?account=${account}&limit=100`);
  expect(mine.market).toBe(market.toLowerCase());
  expect(mine.chainId).toBe(31337);
  const balances = await pub.readContract({
    address: getAddress(m.contracts.Payments.address), abi: native.nativePaymentsAbi,
    functionName: "creditOf", args: [account], blockNumber,
  });
  expect(mine.credit).toBe(balances.toString());
  expect(balances).toBeGreaterThanOrEqual(123n);
  for (const row of mine.items) {
    const id = BigInt(row.id);
    const fn = { address: market, abi: native.nativeMarketAbi, blockNumber } as const;
    expect(BigInt(row.balance)).toBe(await pub.readContract({ ...fn, functionName: "balanceOf", args: [account, id] }));
    expect(BigInt(row.totalSupply)).toBe(await pub.readContract({ ...fn, functionName: "totalSupply", args: [id] }));
    expect(row.live).toBe(await pub.readContract({ ...fn, functionName: "live", args: [id] }));
    for (const side of ["asks", "bids"] as const) {
      for (const { maker, quantity, price, orderId, minNetPerUnit } of row[side]) {
        const order = await pub.readContract({ ...fn, functionName: side === "asks" ? "askOf" : "bidOf", args: [id, maker] });
        expect(order).toEqual({ quantity: BigInt(quantity), price: BigInt(price), orderId: BigInt(orderId), minNetPerUnit: BigInt(minNetPerUnit) });
      }
    }
  }

  const offered = await api("?offered=1");
  const rate = offered.items.find(r => r.id === m.rateId.toString());
  expect(rate?.bids).toContainEqual(expect.objectContaining({ maker: account.toLowerCase(), price: parseEther("1").toString() }));
  const expired = mine.items.find(r => !r.live && r.balance === "1" && r.totalSupply === "1");
  expect(expired?.asks).toEqual([]);
  expect(expired?.bids).toEqual([]);
  expect(mine.receipts).toContainEqual(expect.objectContaining({ actionId: expired!.id, claimed: false, balance: "0" }));
  const other = await api(`?account=${rateOwner}`);
  expect(other.receipts).toContainEqual(expect.objectContaining({ actionId: expired!.id, claimed: true, balance: "1" }));
  const { activity } = await api(`?id=${expired!.id}`);
  expect(activity.filter(e => e.kind === "BidSet").map(e => e.amount)).toEqual(["80", "150", "200"]);
  expect(activity.find(e => e.kind === "BidCanceled")?.amount).toBe("80");
  expect(activity.find(e => e.kind === "Traded")?.amount).toBe("100");

  const nft = mine.items.find(r => r.collection && r.tokenId === "1");
  expect(nft?.asks[0]?.minNetPerUnit).toBe(parseEther("0.94").toString());
  const collection = nft!.collection!;
  const one = await api(`?collection=${collection}&tokenId=1&listed=1&sort=lowest`);
  expect(one.items.map(r => r.id)).toEqual([nft!.id]);
  const collections = await fetch(server + "/v1/collections").then(r => r.json()) as {items: {collection: string; count: number}[]};
  expect(collections.items).toContainEqual({ collection, count: 1 });
  expect((await api("?listed=1&sort=highest&limit=1")).next).toBe(1);
  expect((await fetch(server + "/v1?id=oops")).status).toBe(400);
  expect((await fetch(server + "/v1/collections?limit=101")).status).toBe(400);
});
