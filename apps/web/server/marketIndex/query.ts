import { getAddress, isAddress, zeroAddress, type Address } from "viem";
import { rehearsal } from "@/lib/mainnet";
import { manifest, snapshot, type Snapshot } from "./snapshot";

const ascending = (x: bigint, y: bigint) => x < y ? -1 : x > y ? 1 : 0;
type Query = Record<string, string | undefined>;

function query(data: Snapshot, q: Query, collections: boolean, offset: number, limit: number) {
  const account = q.account ? getAddress(q.account) : undefined;
  const collection = q.collection ? getAddress(q.collection) : undefined;
  const search = q.name?.trim().toLowerCase();
  const slice = <T,>(rows: T[]) => rows.slice(offset, offset + limit);
  const next = (length: number) => offset + limit < length ? offset + limit : null;
  const items = data.items.map(item => {
    const book = data.orders.filter(o => o.id === item.id);
    const side = (bid: boolean) => book.filter(o => o.bid === bid).sort((a, b) =>
      (bid ? -1 : 1) * ascending(a.price, b.price) || ascending(a.orderId, b.orderId))
      .filter((o, i) => i < 20 || o.maker === account)
      .map(({ maker, price, quantity, orderId, minNetPerUnit }) => ({ maker, price, quantity, orderId, minNetPerUnit }));
    const latest = book.reduce((n, o) => !o.bid && o.orderId > n ? o.orderId : n, 0n);
    return { ...item, latest, balance: data.balance(item.id, account ?? (q.viewer ? getAddress(q.viewer) : undefined)), asks: side(false), bids: side(true) };
  });
  if (collections) {
    const counts = new Map<Address, { collection: Address; listed: number; count: number }>();
    for (const item of items) if (item.collection) {
      const row = counts.get(item.collection) ?? { collection: item.collection, listed: 0, count: 0 };
      row.count++;
      if (item.live && item.asks.length) row.listed++;
      counts.set(item.collection, row);
    }
    return { ...data.head, items: slice([...counts.values()]), next: next(counts.size) };
  }
  const matches = new Set(items.filter(i =>
    (!collection || i.collection === collection) && (!q.id || i.id === BigInt(q.id)) &&
    (!q.tokenId || i.tokenId === BigInt(q.tokenId)) && (!search || i.name?.toLowerCase().includes(search))
  ).map(i => i.id));
  const relevant = (id: bigint) => (!collection && !q.id && !search) || matches.has(id);
  const mine = (o: { maker: Address }) => o.maker === account;
  const listed = q.listed === "1";
  const live = listed || q.offered === "1" || q.live === "1";
  const positions = q.part && q.part !== "items" ? [] : items.filter(i => {
    if (!matches.has(i.id) || (live && !i.live) || (listed && !i.asks.length) ||
      (q.offered === "1" && !i.bids.length) || (q.type && (q.type === "nft") !== !!i.collection)) return false;
    if (!account) return true;
    switch (q.position) {
      case "owned": return i.balance > 0n;
      case "listed": return i.live && i.asks.some(mine);
      case "received": return i.live && i.balance > 0n && i.bids.some(o => !mine(o));
      case "nfts": return i.live && !!i.collection && i.balance > 0n;
      case "actions": return i.live && !i.collection && i.balance > 0n;
      case "offers": return i.bids.some(mine);
      case "release": return !i.live && i.bids.some(mine);
      default: return i.balance > 0n || i.asks.some(mine) || i.bids.some(mine);
    }
  });
  if (listed && q.sort === "recent") positions.sort((a, b) => ascending(b.latest, a.latest));
  if (listed && (q.sort === "highest" || q.sort === "lowest"))
    positions.sort((a, b) => (q.sort === "highest" ? -1 : 1) * ascending(a.asks[0]!.price + a.valuePerUnit, b.asks[0]!.price + b.valuePerUnit));

  const receipts = q.part && q.part !== "receipts" ? [] : data.receipts.filter(r =>
    relevant(r.actionId) && (!account || r.holder === account || data.balance(r.id, account) > 0n));
  const txs = new Set(q.part && q.part !== "activity" ? [] : data.activity.filter(r =>
    relevant(r.id) && (!account || r.from === account || r.to === account)).map(r => r.tx));
  const page = new Set(slice([...txs]));
  let portfolio;
  if (account && (!q.part || q.part === "items") && !offset) {
    const held = items.filter(i => i.live && i.balance > 0n);
    const nfts = held.filter(i => i.collection).length;
    const escrow = (expired: boolean) => items.reduce((sum, i) =>
      expired && i.live ? sum : sum + i.bids.filter(mine).reduce((n, o) => n + o.price * o.quantity, 0n), 0n);
    const last = data.activity.find(e => e.kind === "Withdrawn" && e.from === account && e.amount > 0n);
    portfolio = {
      received: String(held.filter(i => i.bids.some(o => !mine(o))).length),
      nfts: String(nfts), liveActions: String(held.length - nfts), escrowWei: escrow(false), releaseWei: escrow(true),
      lastWithdrawal: last ? { to: last.to, amount: last.amount, tx: last.tx, timestamp: last.timestamp } : null,
    };
  }
  return {
    ...data.head, portfolio, credit: account ? data.credits.get(account) ?? 0n : 0n,
    items: slice(positions).map(({ latest, ...item }) => item),
    receipts: slice(receipts).map(r => ({ ...r, balance: data.balance(r.id, account) })),
    activityComplete: true, activity: data.activity.filter(r => page.has(r.tx)),
    next: next(Math.max(positions.length, receipts.length, txs.size)),
  };
}

export async function respond(request: Request, collections: boolean, chain: 1 | 11155111) {
  if (rehearsal || manifest.chainId !== chain || Number(process.env.NEXT_PUBLIC_CHAIN_ID) !== chain ||
      process.env.NEXT_PUBLIC_NATIVE_MARKET_ADDRESS !== manifest.contracts.Market.address)
    return new Response(null, { status: 404 });
  const q: Query = Object.fromEntries(new URL(request.url).searchParams);
  const limit = Number(q.limit ?? 40), offset = Number(q.offset ?? 0);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) ||
    offset < 0 || offset > 2147483647 || (q.account !== undefined && (!isAddress(q.account) || q.account === zeroAddress)) ||
    (q.viewer !== undefined && !isAddress(q.viewer)) ||
    (q.collection !== undefined && !isAddress(q.collection)) ||
    (q.id !== undefined && (!/^\d{1,49}$/.test(q.id) || BigInt(q.id) >= 1n << 160n)) ||
    (q.tokenId !== undefined && (!q.collection || !/^\d{1,78}$/.test(q.tokenId) || BigInt(q.tokenId) >= 1n << 256n)) ||
    (q.name !== undefined && (!q.name.trim() || q.name.length > 128 || q.name.includes("\0"))) ||
    (q.part !== undefined && !["items", "receipts", "activity"].includes(q.part)) ||
    (q.position !== undefined && (!q.account || !["offers", "release", "actions", "nfts", "owned", "listed", "received"].includes(q.position))) ||
    (q.type !== undefined && !["nft", "other"].includes(q.type)) ||
    (q.sort !== undefined && !["lowest", "highest", "newest", "recent"].includes(q.sort)) ||
    [q.listed, q.offered, q.live].some(v => v !== undefined && v !== "0" && v !== "1"))
    return Response.json({ error: "Invalid filter or page" }, { status: 400 });
  try {
    // Older tabs request this same-origin API. Once a dedicated indexer is
    // configured, those requests must not restart a full chain scan either.
    const index = process.env.NEXT_PUBLIC_INDEXER_URL;
    if (chain === 1 && index?.startsWith("https://")) {
      const url = new URL(collections ? "/v1/collections" : "/v1", index);
      url.search = new URL(request.url).search;
      const upstream = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000) });
      if (!upstream.ok) return new Response(null, { status: upstream.status });
      const data = await upstream.json();
      if (data.chainId !== chain || data.market?.toLowerCase() !== manifest.contracts.Market.address.toLowerCase())
        throw new Error("Wrong indexer deployment");
      return Response.json(data, { headers: { "Cache-Control": "no-store" } });
    }
    const result = query(await snapshot(), q, collections, offset, limit);
    return new Response(JSON.stringify(result, (_, v) => typeof v === "bigint" ? String(v) : v), {
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Market index", error);
    return Response.json({ error: "Market index unavailable" }, { status: 503 });
  }
}
