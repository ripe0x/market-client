// The indexer against a real seeded chain: live/terminal statuses, SQL price parity with the
// contract, effective expiry via the exclusive deadline (no finalizeExpiry event), D516 asking
// prices (bought-and-unclaimed, resale), positions and fill history. No mocks; a real Anvil +
// Ponder + REST round trip.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, createWriteStream } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { marketAbi, priceAt, toSchedule, type ApiAccount, type ApiFill, type ApiOrder, type ApiPositions, type ApiStatus, type Page } from "./imports";
import { ACCOUNTS, freePort, startChain, type Chain } from "@market/protocol/devchain";
import { seed, ME, SELLERS } from "@market/protocol/devchain/seed";
import { afterAll, beforeAll, expect, test } from "vitest";

const E = (eth: string) => BigInt(Math.round(Number(eth) * 1e9)) * 10n ** 9n; // eth -> wei, exact for our values

let c: Chain;
let s: Awaited<ReturnType<typeof seed>>;
let ponder: ChildProcess;
let api = "";
let dir = "";

type TokenView = { listing: ApiOrder | null; offers: ApiOrder[]; fills: ApiFill[] };

async function get<T>(path: string): Promise<T> {
  const r = await fetch(api + path);
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json() as Promise<T>;
}
async function synced(n?: bigint) {
  const target = n ?? (await c.pub.getBlockNumber({ cacheTime: 0 }));
  for (let i = 0; i < 300; i++) {
    try { const st = await get<ApiStatus>("/api/status"); if (BigInt(st.block) >= target) return; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`indexer did not reach block ${target}`);
}
async function pollCycle() { await c.test.mine({ blocks: 6 }); await synced(); }

beforeAll(async () => {
  c = await startChain();
  s = await seed(c);
  const port = await freePort();
  api = `http://127.0.0.1:${port}`;
  dir = mkdtempSync(join(tmpdir(), "ponder-test-"));
  ponder = spawn("npx", ["ponder", "start", "--schema", "market_test", "--port", String(port)], {
    cwd: resolve(import.meta.dirname, ".."),
    env: { ...process.env, PONDER_CHAIN_ID: "31337", PONDER_RPC_URL: c.rpcUrl, PGLITE_DIR: dir },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  const log = createWriteStream(join(tmpdir(), `market-indexer-sales-${process.pid}.log`));
  ponder.stdout?.pipe(log);
  ponder.stderr?.pipe(log);
  await synced();
  await pollCycle();
}, 300_000);

afterAll(async () => {
  try { if (ponder.pid) process.kill(-ponder.pid, "SIGKILL"); } catch {}
  c?.stop();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test("status reports the scores-v1 deployment", async () => {
  const st = await get<ApiStatus>("/api/status");
  expect(st.ready).toBe(true);
  expect(st.releaseId).toBe("scores-v1");
  expect(BigInt(st.block)).toBeGreaterThan(0n);
});

test("live listings are sales with an active ask; sold and not_for_sale are excluded", async () => {
  const live = await get<Page<ApiOrder>>("/api/listings?limit=200");
  const addrs = new Set(live.items.map((o) => o.address.toLowerCase()));
  // fixed was bought-and-claimed -> 'sold', not live.
  expect(addrs.has(s.orders.fixed.toLowerCase())).toBe(false);
  // falling/rising/meridian/myListing are live sales with their initial ask.
  expect(addrs.has(s.orders.falling.toLowerCase())).toBe(true);
  // held is live on chain but bought-and-unclaimed (no active ask) -> not_for_sale, excluded.
  expect(addrs.has(s.accounts.held.toLowerCase())).toBe(false);
  // resale was re-asked at 0.7 -> live, included.
  expect(addrs.has(s.accounts.resale.toLowerCase())).toBe(true);
  for (const o of live.items) {
    expect(o.kind).toBe("sale");
    expect(o.status).toBe("live");
    expect(o.escrowed).toBe(true); // a live sale escrows the NFT from activation (D513)
    expect(o.ask!.active).toBe(true);
  }
});

test("a sold order carries the right status and its buyer as owner", async () => {
  const sold = await get<ApiOrder>(`/api/orders/${s.orders.fixed}`);
  expect(sold.status).toBe("sold");
  expect(sold.state).toBe(2);
  // D517: buy-and-claim first moves the order's Actions token to the buyer's recipient, who keeps
  // it as the executed record and becomes the residual (so also the payee of any surplus). The
  // seller the sale paid is on the fill.
  expect(sold.owner.toLowerCase()).toBe(ACCOUNTS[5].toLowerCase()); // BIDDERS[1], the buyer
  expect(sold.payee!.toLowerCase()).toBe(ACCOUNTS[5].toLowerCase());
});

test("SQL priceNow matches the contract priceAt for a falling listing", async () => {
  const st = await get<ApiStatus>("/api/status");
  const o = await get<ApiOrder>(`/api/orders/${s.orders.falling}?at=${st.timestamp}`);
  expect(o.schedule).toBeDefined();
  // A sale's priceNow comes from its active ask (here the initial ask == the config schedule).
  const expected = priceAt(toSchedule(o.ask!.schedule), BigInt(st.timestamp));
  expect(o.priceNow).toBe(expected.toString());
  expect(o.deadline).toBe("0"); // perpetual
});

test("effective expiry uses the exclusive deadline without a finalizeExpiry event", async () => {
  const offer = await get<ApiOrder>(`/api/orders/${s.orders.tokenOffer}`);
  const deadline = BigInt(offer.deadline);
  expect(deadline).toBeGreaterThan(0n);
  expect(offer.state).toBe(1);
  const before = await get<ApiOrder>(`/api/orders/${s.orders.tokenOffer}?at=${deadline - 1n}`);
  expect(before.status).not.toBe("expired");
  const atDeadline = await get<ApiOrder>(`/api/orders/${s.orders.tokenOffer}?at=${deadline}`);
  expect(atDeadline.status).toBe("expired");
});

test("collection offers are listed highest-first", async () => {
  const col = s.collections.driftlines;
  const offers = await get<ApiOrder[]>(`/api/collections/${col}/offers`);
  expect(offers.length).toBeGreaterThan(0);
  for (const o of offers) { expect(o.kind).toBe("bid"); expect(o.nft!.toLowerCase()).toBe(col.toLowerCase()); }
  for (let i = 1; i < offers.length; i++) expect(BigInt(offers[i]!.priceNow!)).toBeLessThanOrEqual(BigInt(offers[i - 1]!.priceNow!));
  // The collection-wide bid offers an absolute 0.55 ETH per token and pays the owner (the bidder).
  const collOffer = offers.find((o) => o.address.toLowerCase() === s.orders.collectionOffer.toLowerCase());
  expect(collOffer!.priceNow).toBe(E("0.55").toString());
  expect(collOffer!.payee!.toLowerCase()).toBe(ACCOUNTS[4].toLowerCase()); // BIDDERS[0]
});

test("positions return the account's own listings (incl. bought-and-unclaimed) and offers", async () => {
  const pos = await get<ApiPositions>(`/api/accounts/${ME}/positions`);
  expect((pos as unknown as { purchases?: unknown }).purchases).toBeUndefined();
  const listed = new Map(pos.listings.map((o) => [o.address.toLowerCase(), o]));
  const offered = new Set(pos.offers.map((o) => o.address.toLowerCase()));
  expect(listed.has(s.orders.myListing.toLowerCase())).toBe(true);
  expect(offered.has(s.orders.myOffer.toLowerCase())).toBe(true);
  // held: ME bought the order's Actions token without claiming -> a not_for_sale listing ME owns.
  const held = listed.get(s.accounts.held.toLowerCase());
  expect(held).toBeDefined();
  expect(held!.status).toBe("not_for_sale");
  expect(held!.owner.toLowerCase()).toBe(ME.toLowerCase());
  // The new "Yours" fields are always present; ME has no reserved/unknown orders and is owed no credits.
  expect(Array.isArray(pos.reserved)).toBe(true);
  expect(Array.isArray(pos.other)).toBe(true);
  expect(pos.other).toHaveLength(0);
  expect(pos.credits).toHaveLength(0);
});

test("positions surface reserved orders and credits owed to the account", async () => {
  if (!s.accounts.reserved) return; // Artwork example not deployed
  // SELLERS[1] issued and executed the reserved Artwork order and is credited its 0.05 ETH surplus.
  const pos = await get<ApiPositions>(`/api/accounts/${SELLERS[1]}/positions`);
  const reserved = pos.reserved.find((o) => o.address.toLowerCase() === s.accounts.reserved!.toLowerCase());
  expect(reserved).toBeDefined();
  expect(reserved!.kind).toBe("reserved");
  expect(reserved!.status).toBe("executed");
  // The surplus credit is owed to SELLERS[1] by the reserved order, joined to that order's kind.
  const cr = pos.credits.find((x) => x.order.toLowerCase() === s.accounts.reserved!.toLowerCase());
  expect(cr).toBeDefined();
  expect(cr!.kind).toBe("reserved");
  expect(cr!.amount).toBe(E("0.05").toString());
});

test("a bought-and-unclaimed listing is not_for_sale, owned by the buyer, NFT still escrowed", async () => {
  const held = await get<ApiOrder>(`/api/orders/${s.accounts.held}`);
  expect(held.kind).toBe("sale");
  expect(held.state).toBe(1); // still live on chain
  expect(held.status).toBe("not_for_sale");
  expect(held.owner.toLowerCase()).toBe(ME.toLowerCase());
  expect(held.escrowed).toBe(true); // the NFT stays in the order
  // The ask on record is the issuer's initial ask, now inactive (ME, not the issuer, owns it).
  expect(held.ask).not.toBeNull();
  expect(held.ask!.active).toBe(false);
  expect(held.ask!.seller.toLowerCase()).toBe(ACCOUNTS[2].toLowerCase()); // SELLERS[0], the issuer
  // The Buy recorded a fill delivering only the Actions token, for the absolute 0.5 ETH ask price.
  const tok = await get<TokenView>(`/api/tokens/${s.collections.meridian}/${s.accounts.heldNftId}`);
  const f = tok.fills.find((x) => x.order.toLowerCase() === s.accounts.held.toLowerCase());
  expect(f).toBeDefined();
  expect(f!.delivered).toBe("actions_token");
  expect(f!.price).toBe(E("0.5").toString());
  expect(f!.buyer.toLowerCase()).toBe(ME.toLowerCase());
  expect(f!.seller.toLowerCase()).toBe(ACCOUNTS[2].toLowerCase()); // the owner paid
  // The token's listing is this live not_for_sale order that still holds the NFT.
  expect(tok.listing!.address.toLowerCase()).toBe(s.accounts.held.toLowerCase());
  expect(tok.listing!.status).toBe("not_for_sale");
});

test("a resold listing is live at its new asking price, owned by the first buyer", async () => {
  const resale = await get<ApiOrder>(`/api/orders/${s.accounts.resale}`);
  expect(resale.kind).toBe("sale");
  expect(resale.state).toBe(1);
  expect(resale.status).toBe("live");
  expect(resale.owner.toLowerCase()).toBe(ACCOUNTS[5].toLowerCase()); // BIDDERS[1], the first buyer
  expect(resale.ask).not.toBeNull();
  expect(resale.ask!.active).toBe(true);
  expect(resale.ask!.seller.toLowerCase()).toBe(ACCOUNTS[5].toLowerCase());
  expect(resale.priceNow).toBe(E("0.7").toString()); // the new ask, absolute 0.7 ETH
  // The first buyer's Buy delivered only the Actions token at the original 0.4 ETH ask.
  const tok = await get<TokenView>(`/api/tokens/${s.collections.meridian}/${s.accounts.resaleNftId}`);
  const f = tok.fills.find((x) => x.order.toLowerCase() === s.accounts.resale.toLowerCase());
  expect(f!.delivered).toBe("actions_token");
  expect(f!.price).toBe(E("0.4").toString());
});

test("a settled sale is recorded as a fill with the right split", async () => {
  const col = s.collections.driftlines;
  const order = await get<ApiOrder>(`/api/orders/${s.orders.fixed}`);
  const token = await get<TokenView>(`/api/tokens/${col}/${order.tokenId}`);
  const f = token.fills.find((x) => x.order.toLowerCase() === s.orders.fixed.toLowerCase());
  expect(f).toBeDefined();
  // buy-and-claim delivered the NFT; price 0.85 ETH, 1% fee, 5% royalty (driftlines).
  expect(f!.delivered).toBe("nft");
  expect(f!.seller.toLowerCase()).toBe(ACCOUNTS[2].toLowerCase()); // SELLERS[0]
  expect(f!.buyer.toLowerCase()).toBe(ACCOUNTS[5].toLowerCase()); // BIDDERS[1]
  expect(f!.price).toBe(E("0.85").toString());
  expect(f!.royalty).toBe((E("0.85") * 5n / 100n).toString());
  expect(BigInt(f!.fee) + BigInt(f!.royalty) + BigInt(f!.proceeds)).toBe(BigInt(f!.price));
});

test("a reserved Artwork action is indexed, completed, with an action_performed event and surplus credit", async () => {
  const a = s.accounts;
  if (!a.reserved) return; // Artwork example not deployed
  const reserved = await get<ApiOrder>(`/api/orders/${a.reserved}`);
  expect(reserved.kind).toBe("reserved");
  expect(reserved.state).toBe(2); // executed (completed)
  expect(reserved.status).toBe("executed");
  const acct = await get<ApiAccount>(`/api/accounts/${a.reserved}`);
  expect(acct.history.some((e) => e.kind === "action_performed")).toBe(true);
  expect(acct.credits.some((cr) => cr.amount === E("0.05").toString())).toBe(true); // 0.05 ETH surplus
});

test("a foreign Order clone created outside Market is never indexed", async () => {
  const impl = c.deployment.orderImplementation!;
  const initCode = `0x3d602d80600a3d3981f3363d3d373d3d3d363d73${impl.slice(2).toLowerCase()}5af43d82803e903d91602b57fd5bf3` as `0x${string}`;
  const hash = await c.wallet(ACCOUNTS[0]).sendTransaction({ data: initCode, account: ACCOUNTS[0], chain: c.chain });
  const receipt = await c.pub.waitForTransactionReceipt({ hash });
  const clone = receipt.contractAddress!;
  expect(await c.pub.readContract({ address: c.deployment.market, abi: marketAbi, functionName: "isOrder", args: [clone] })).toBe(false);
  await pollCycle();
  const r = await fetch(api + `/api/orders/${clone}`);
  expect(r.status).toBe(404);
  const live = await get<Page<ApiOrder>>("/api/listings?limit=200");
  expect(live.items.some((o) => o.address.toLowerCase() === clone.toLowerCase())).toBe(false);
});

test("a maxRoyaltyBps=0 sale on a royalty collection is marked blocked by the poll", async () => {
  await pollCycle(); // run the quote poll on the live listing
  const o = await get<ApiOrder>(`/api/orders/${s.accounts.royaltyBlocked}`);
  expect(o.kind).toBe("sale");
  expect(o.maxRoyaltyBps).toBe(0); // the ask's royalty limit
  // quote() is advisory and would show it live; the poll applies the ask's maxRoyaltyBps against
  // the capped royalty.
  expect(o.quoteError).toBe("RoyaltyAboveLimit");
  expect(o.status).toBe("blocked");
  const live = await get<Page<ApiOrder>>("/api/listings?limit=200");
  expect(live.items.some((x) => x.address.toLowerCase() === s.accounts.royaltyBlocked.toLowerCase())).toBe(false);
});
