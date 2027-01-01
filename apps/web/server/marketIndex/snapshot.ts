import { marketEvents, paymentEvents } from "@market/protocol/native-events";
import { native } from "@market/protocol";
import {
  createPublicClient, getAddress, isAddressEqual, keccak256, parseAbi, parseEventLogs, zeroAddress,
  type Address, type Hex, type Log,
} from "viem";
import { mainnet, sepolia } from "viem/chains";
import { RPC_URL_OVERRIDE, sepoliaRpc } from "@/lib/env";
import { publicRpc } from "@/lib/publicRpc";
import { fromManifest } from "@/lib/marketRelease";
import { ethereum, payout } from "@/lib/mainnet";
import testnet from "@/public/docs/sepolia-1.1.0.json";

// One deployment per build. No request controls the RPC, contracts or block range.
export const manifest = payout ?? ethereum ?? testnet;
const d = fromManifest(manifest);
const payments = getAddress(manifest.contracts.Payments.address);
const escrowAbi = parseAbi(["function totalBidEscrow() view returns (uint256)"]);
const market = { address: d.market, abi: native.nativeMarketAbi } as const;
const client = createPublicClient({
  chain: ethereum ? mainnet : sepolia, cacheTime: 0, batch: { multicall: { batchSize: 8192 } },
  transport: publicRpc(d.chainId, RPC_URL_OVERRIDE ?? sepoliaRpc, { retryCount: 1, timeout: 4500 }),
});
type Event = {
  position: bigint; timestamp: bigint; tx: Hex; id: bigint; kind: string; from: Address; to: Address;
  quantity: bigint; amount: bigint; net?: bigint;
};
type Receipt = {
  id: bigint; actionId: bigint; holder: Address; beneficiary: Address; quantity: bigint; resultHash: Hex; claimed: boolean;
};
type Header = { number: bigint; hash: Hex; timestamp: bigint };
const byPosition = (a: Event, b: Event) => a.position > b.position ? -1 : 1;

async function project(logs: Log[], header: Header) {
  const { number: blockNumber, timestamp } = header;
  const created = new Map<bigint, { id: bigint; issuer: Address; created: bigint }>();
  const names = new Map<bigint, { name: string; description: string }>();
  const supplies = new Map<bigint, bigint>();
  const balances = new Map<string, bigint>();
  const credits = new Map<Address, bigint>();
  const receipts = new Map<bigint, Receipt>();
  const activity: Event[] = [];
  const makers = new Map<string, { id: bigint; maker: Address; bid: boolean }>();
  const balance = (id: bigint, account?: Address) => balances.get(id + "/" + account) ?? 0n;
  const decoded = parseEventLogs({ abi: [...marketEvents, ...paymentEvents], logs, strict: true });
  for (const e of decoded) {
    if (e.blockNumber == null || e.blockTimestamp == null || e.logIndex == null || e.transactionHash == null || e.removed)
      throw new Error("Incomplete log");
    const kind = e.eventName;
    const payment = kind === "Credited" || kind === "Withdrawn";
    if (!isAddressEqual(e.address, payment ? payments : d.market)) continue;
    const position = (e.blockNumber << 64n) + (BigInt(e.logIndex) << 32n);
    const source = {
      position, tx: e.transactionHash, kind,
      timestamp: e.blockTimestamp,
    };
    function add(id: bigint, from: Address, to: Address, quantity = 0n, amount = 0n, net?: bigint, index = 0) {
      activity.push({ ...source, position: position + BigInt(index), id, from, to, quantity, amount, net });
    }
    function move(from: Address, to: Address, id: bigint, n: bigint, index = 0) {
      if (!n) return;
      if (from === zeroAddress) supplies.set(id, (supplies.get(id) ?? 0n) + n);
      if (to === zeroAddress) supplies.set(id, (supplies.get(id) ?? 0n) - n);
      if (from !== zeroAddress && balance(id, from) < n) throw new Error("Missing transfer");
      if (from !== zeroAddress) balances.set(id + "/" + from, balance(id, from) - n);
      if (to !== zeroAddress) balances.set(id + "/" + to, balance(id, to) + n);
      add(id, from, to, n, 0n, undefined, index);
    }
    const { eventName, args: a } = e;
    switch (eventName) {
      case "Created":
        created.set(a.id, { id: a.id, issuer: a.issuer, created: position });
        add(a.id, a.issuer, a.owner);
        break;
      case "ActionNamed":
        names.set(a.id, { name: a.name, description: a.description });
        break;
      case "TransferSingle":
        move(a.from, a.to, a.id, a.value);
        break;
      case "TransferBatch":
        a.ids.forEach((id, i) => move(a.from, a.to, id, a.values[i]!, i));
        break;
      case "AskSet":
      case "BidSet": {
        const maker = "seller" in a ? a.seller : a.bidder;
        const bid = eventName === "BidSet";
        makers.set([a.id, maker, bid].join("/"), { id: a.id, maker, bid });
        add(a.id, maker, zeroAddress, a.quantity, a.quantity * a.price);
        break;
      }
      case "AskRemoved":
        makers.delete([a.id, a.seller, false].join("/"));
        add(a.id, a.seller, zeroAddress);
        break;
      case "BidCanceled":
        makers.delete([a.id, a.bidder, true].join("/"));
        add(a.id, a.bidder, zeroAddress, 0n, a.amount);
        break;
      case "Traded":
        add(a.id, a.seller, a.buyer, a.quantity, a.gross, a.net);
        break;
      case "Executed":
        if (a.receiptId) receipts.set(a.receiptId, {
          id: a.receiptId, actionId: a.id, holder: a.holder, beneficiary: a.beneficiary,
          quantity: a.units, resultHash: a.resultHash, claimed: false,
        });
        add(a.id, a.holder, a.beneficiary, a.units);
        break;
      case "ReceiptClaimed": {
        const r = receipts.get(a.receiptId);
        if (!r) throw new Error("Missing receipt");
        r.claimed = true;
        add(r.actionId, r.holder, a.recipient, 1n);
        break;
      }
      case "Credited":
        credits.set(a.recipient, (credits.get(a.recipient) ?? 0n) + a.amount);
        add(0n, a.source, a.recipient, 0n, a.amount);
        break;
      case "Withdrawn":
        if ((credits.get(a.owner) ?? 0n) < a.amount) throw new Error("Missing payment");
        credits.set(a.owner, (credits.get(a.owner) ?? 0n) - a.amount);
        add(0n, a.owner, a.recipient, 0n, a.amount);
    }
  }

  // Logs discover makers. Read the surviving orders, floors and supply
  // directly at the same block, including partial fills and replacements.
  const [items, orders, totalCredits, totalEscrow] = await Promise.all([
    Promise.all([...created.values()].reverse().map(async row => {
      const address = native.actionAddress(row.id);
      const [spec, totalSupply] = await Promise.all([
        client.readContract({ address, abi: native.nativeActionAbi, functionName: "spec", blockNumber }),
        client.readContract({ ...market, functionName: "totalSupply", args: [row.id], blockNumber }),
      ]);
      if (supplies.get(row.id) !== totalSupply) throw new Error("Incomplete supply history");
      const { target, selector, supply, maxUnits, consumable, deadline, valuePerUnit, policy } = spec;
      const nft = isAddressEqual(policy, d.nftPolicy!.address);
      return {
        ...row, address, target, selector, supply, maxUnits, consumable, deadline, valuePerUnit, policy,
        totalSupply, live: totalSupply > 0n && (!deadline || deadline > timestamp),
        collection: nft ? target : null, tokenId: nft ? BigInt(spec.words[2]!.value) : null,
        ...names.get(row.id),
      };
    })),
    Promise.all([...makers.values()].map(async ({ id, maker, bid }) => ({
      id, maker, bid, ...await client.readContract({
        ...market, functionName: bid ? "bidOf" : "askOf", args: [id, maker], blockNumber,
      }),
    }))),
    client.readContract({ address: payments, abi: native.nativePaymentsAbi, functionName: "totalCredits", blockNumber }),
    client.readContract({ address: d.market, abi: escrowAbi, functionName: "totalBidEscrow", blockNumber }),
  ]);
  if ([...credits.values()].reduce((n, value) => n + value, 0n) !== totalCredits ||
      orders.reduce((n, o) => o.bid ? n + o.price * o.quantity : n, 0n) !== totalEscrow ||
      [...receipts.values()].some(r => (supplies.get(r.id) ?? 0n) !== (r.claimed ? 1n : 0n)) ||
      [...supplies.keys()].some(id => !created.has(id) && !receipts.has(id)))
    throw new Error("Incomplete Market history");
  const byId = new Map(items.map(i => [i.id, i]));
  const metadata = (id: bigint) => {
    const item = byId.get(id);
    return item && { name: item.name, collection: item.collection, tokenId: item.tokenId, issuer: item.issuer };
  };
  return {
    head: { chainId: d.chainId, market: d.market, block: blockNumber, timestamp },
    balance, credits, items, orders: orders.filter(o => o.quantity > 0n),
    receipts: [...receipts.values()].reverse().map(r => ({ ...r, ...metadata(r.actionId) })),
    activity: activity.sort(byPosition).map(r => ({
      ...r, ...metadata(r.id), quantity: r.kind === "Created" ? byId.get(r.id)!.supply : r.quantity,
    })),
  };
}
export type Snapshot = Awaited<ReturnType<typeof project>>;
let last: { header: Header; logs: Log[]; value: Snapshot } | undefined;
let underway: Promise<Snapshot> | undefined;
let checked = 0;

async function refresh() {
  const blockNumber = await native.nativeBlock(client, d);
  const [header, vault, code] = await Promise.all([
    client.getBlock({ blockNumber }),
    client.readContract({ ...market, functionName: "payments", blockNumber }),
    client.getCode({ address: d.nftPolicy!.address, blockNumber }),
  ]);
  if (!isAddressEqual(vault, payments) || !code || keccak256(code) !== d.nftPolicy!.runtimeHash)
    throw new Error("Wrong Market deployment");
  if (last?.header.hash === header.hash) return last.value;
  // Check ancestry before reusing a warm instance's logs. A cold start or
  // reorganization reconstructs the full history from the creation block.
  const prior = last && last.header.number < blockNumber &&
    (await client.getBlock({ blockNumber: last.header.number })).hash === last.header.hash ? last : undefined;
  const logs = prior ? prior.logs.slice() : [];
  const start = prior ? prior.header.number + 1n : BigInt(manifest.marketStartBlock);
  for (let fromBlock = start; fromBlock <= blockNumber; fromBlock += 1200n) {
    const toBlock = fromBlock + 1199n < blockNumber ? fromBlock + 1199n : blockNumber;
    // The public gateway throttles a burst and the fallback has pruned older logs, so pace a long scan.
    if (fromBlock !== start) await new Promise(r => setTimeout(r, 250));
    const rows = await client.getLogs({ address: [d.market, payments], fromBlock, toBlock });
    // Some providers omit blockTimestamp. Resolve it once per new block.
    const missing = new Set(rows.filter(r => r.blockTimestamp == null).map(r => r.blockNumber));
    const times = new Map(await Promise.all([...missing].map(async n => {
      const block = await client.getBlock({ blockNumber: n });
      return [n, block.timestamp] as const;
    })));
    for (const row of rows) logs.push({ ...row, blockTimestamp: row.blockTimestamp ?? times.get(row.blockNumber) });
  }
  const value = await project(logs, header);
  if ((await client.getBlock({ blockNumber })).hash !== header.hash) throw new Error("Market head changed");
  last = { header, logs, value };
  return value;
}
export function snapshot() {
  if (last && Date.now() - checked < 3500) return Promise.resolve(last.value);
  return underway ??= refresh().then(data => { checked = Date.now(); return data; })
    .finally(() => { underway = undefined; });
}
