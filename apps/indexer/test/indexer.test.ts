// The indexer against a real seeded chain: live/terminal statuses, SQL price parity with the
// contract, effective expiry via the exclusive deadline (no finalizeExpiry event), positions,
// and fill history. No mocks; a real Anvil + Ponder + REST round trip.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, createWriteStream } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { marketAbi, priceAt, toSchedule, type ApiAccount, type ApiOrder, type ApiPositions, type ApiStatus, type Page } from "./imports";
import { ACCOUNTS, freePort, startChain, type Chain } from "@market/protocol/devchain";
import { seed, ME } from "@market/protocol/devchain/seed";
import { afterAll, beforeAll, expect, test } from "vitest";

let c: Chain;
let s: Awaited<ReturnType<typeof seed>>;
let ponder: ChildProcess;
let api = "";
let dir = "";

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
  const log = createWriteStream(join(tmpdir(), `market-indexer-actions-${process.pid}.log`));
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

test("status reports the owned-v1 deployment", async () => {
  const st = await get<ApiStatus>("/api/status");
  expect(st.ready).toBe(true);
  expect(st.releaseId).toBe("owned-v1");
  expect(BigInt(st.block)).toBeGreaterThan(0n);
});

test("live listings exclude sold orders", async () => {
  const live = await get<Page<ApiOrder>>("/api/listings?limit=200");
  const addrs = new Set(live.items.map((o) => o.address.toLowerCase()));
  // fixed was bought -> 'sold', not live.
  expect(addrs.has(s.orders.fixed.toLowerCase())).toBe(false);
  // falling/rising/meridian are live.
  expect(addrs.has(s.orders.falling.toLowerCase())).toBe(true);
  // A live sale escrows the issuer's token at activation (D513).
  for (const o of live.items) { expect(o.kind).toBe("sale"); expect(o.status).toBe("live"); expect(o.escrowed).toBe(true); }
});

test("a sold order carries the right status and keeps its seller as owner", async () => {
  const sold = await get<ApiOrder>(`/api/orders/${s.orders.fixed}`);
  expect(sold.status).toBe("sold");
  expect(sold.state).toBe(2);
  // The seller owns the order throughout (the buyer only receives the NFT). After the token burns
  // the ending owner (residual) is still the seller, and the sale pays that owner.
  expect(sold.owner.toLowerCase()).toBe(ACCOUNTS[2].toLowerCase()); // SELLERS[0]
  expect(sold.payee!.toLowerCase()).toBe(ACCOUNTS[2].toLowerCase());
});

test("SQL priceNow matches the contract priceAt for a falling listing", async () => {
  const st = await get<ApiStatus>("/api/status");
  const o = await get<ApiOrder>(`/api/orders/${s.orders.falling}?at=${st.timestamp}`);
  expect(o.schedule).toBeDefined();
  const expected = priceAt(toSchedule(o.schedule!), BigInt(st.timestamp));
  expect(o.priceNow).toBe(expected.toString());
  expect(o.deadline).toBe("0"); // perpetual
});

test("effective expiry uses the exclusive deadline without a finalizeExpiry event", async () => {
  const offer = await get<ApiOrder>(`/api/orders/${s.orders.tokenOffer}`);
  const deadline = BigInt(offer.deadline);
  expect(deadline).toBeGreaterThan(0n);
  // On-chain state is still Live (nobody called finalizeExpiry), but the API reports expired at
  // or after the exclusive deadline.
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
  // Prices are returned highest-first (non-increasing).
  for (let i = 1; i < offers.length; i++) expect(BigInt(offers[i]!.priceNow!)).toBeLessThanOrEqual(BigInt(offers[i - 1]!.priceNow!));
  // The collection-wide bid offers an absolute 0.55 ETH per token and pays the owner (the bidder).
  const collOffer = offers.find((o) => o.address.toLowerCase() === s.orders.collectionOffer.toLowerCase());
  expect(collOffer!.priceNow).toBe((55n * 10n ** 16n).toString());
  expect(collOffer!.payee!.toLowerCase()).toBe(ACCOUNTS[4].toLowerCase()); // BIDDERS[0]
});

test("positions return the account's own listings and offers", async () => {
  const pos = await get<ApiPositions>(`/api/accounts/${ME}/positions`);
  const listed = new Set(pos.listings.map((o) => o.address.toLowerCase()));
  const offered = new Set(pos.offers.map((o) => o.address.toLowerCase()));
  expect(listed.has(s.orders.myListing.toLowerCase())).toBe(true);
  expect(offered.has(s.orders.myOffer.toLowerCase())).toBe(true);
});

test("a settled sale is recorded as a fill with the right split", async () => {
  const col = s.collections.driftlines;
  // fixed was token id s.holdings.dMe? No: fixed is on SELLERS[0] token; query its order fills.
  const order = await get<ApiOrder>(`/api/orders/${s.orders.fixed}`);
  const token = await get<{ fills: { order: string; price: string; fee: string; royalty: string; proceeds: string }[] }>(`/api/tokens/${col}/${order.tokenId}`);
  const f = token.fills.find((x) => x.order.toLowerCase() === s.orders.fixed.toLowerCase());
  expect(f).toBeDefined();
  // price 0.85 ETH, 1% fee, 5% royalty (driftlines).
  expect(f!.price).toBe((85n * 10n ** 16n).toString());
  expect(BigInt(f!.fee) + BigInt(f!.royalty) + BigInt(f!.proceeds)).toBe(BigInt(f!.price));
});

test("a covered fixed-price purchase is indexed, exercised, with credits to the issuer", async () => {
  const a = s.accounts;
  const covered = await get<ApiOrder>(`/api/orders/${a.covered}`);
  expect(covered.kind).toBe("covered");
  expect(covered.state).toBe(2);
  expect(covered.status).toBe("exercised");
  // Only the owner may execute a covered purchase; its price (minus royalty) pays the issuer.
  expect(covered.ownerExecutes).toBe(true);
  expect(covered.payee!.toLowerCase()).toBe(covered.issuer.toLowerCase());
  const acct = await get<ApiAccount>(`/api/accounts/${a.covered}`);
  // royalty (2.5% of 0.5) + proceeds == price (0.5 ETH), held as credits.
  expect(acct.totalCredits).toBe(a.executionPrice.toString());
  expect(acct.credits.length).toBe(2);
});

test("the Actions-token premium fill is separate from the covered execution price", async () => {
  const a = s.accounts;
  const premiumTok = await get<{ fills: { price: string; nft: string }[] }>(`/api/tokens/${c.deployment.actions}/${a.actionTokenId}`);
  const execTok = await get<{ fills: { price: string; nft: string }[] }>(`/api/tokens/${s.collections.meridian}/${a.coveredNftId}`);
  const premium = premiumTok.fills.find((f) => f.price === a.premium.toString());
  const exec = execTok.fills.find((f) => f.price === a.executionPrice.toString());
  expect(premium).toBeDefined(); // 0.2 ETH entitlement resale on the Actions collection
  expect(exec).toBeDefined(); // 0.5 ETH NFT execution on the underlying collection
  expect(premium!.nft.toLowerCase()).toBe(c.deployment.actions!.toLowerCase());
  expect(exec!.nft.toLowerCase()).toBe(s.collections.meridian.toLowerCase());
  expect(a.premium).not.toBe(a.executionPrice);
});

test("a reserved Artwork action is indexed with an action_performed event and surplus credit", async () => {
  const a = s.accounts;
  if (!a.reserved) return; // Artwork example not deployed
  const reserved = await get<ApiOrder>(`/api/orders/${a.reserved}`);
  expect(reserved.kind).toBe("reserved");
  expect(reserved.state).toBe(2);
  expect(reserved.status).toBe("exercised");
  const acct = await get<ApiAccount>(`/api/accounts/${a.reserved}`);
  expect(acct.history.some((e) => e.kind === "action_performed")).toBe(true);
  expect(acct.credits.some((cr) => cr.amount === (5n * 10n ** 16n).toString())).toBe(true); // 0.05 ETH surplus
});

test("a foreign Order clone created outside Market is never indexed", async () => {
  const impl = c.deployment.orderImplementation!;
  // Minimal ERC-1167 proxy of the real Order implementation, deployed by a plain CREATE (not Market).
  const initCode = `0x3d602d80600a3d3981f3363d3d373d3d3d363d73${impl.slice(2).toLowerCase()}5af43d82803e903d91602b57fd5bf3` as `0x${string}`;
  const hash = await c.wallet(ACCOUNTS[0]).sendTransaction({ data: initCode, account: ACCOUNTS[0], chain: c.chain });
  const receipt = await c.pub.waitForTransactionReceipt({ hash });
  const clone = receipt.contractAddress!;
  // It runs Order bytecode but Market never announced it.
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
  expect(o.maxRoyaltyBps).toBe(0);
  // quote() is advisory and would show it live; the poll applies maxRoyaltyBps against the capped royalty.
  expect(o.quoteError).toBe("RoyaltyAboveLimit");
  expect(o.status).toBe("blocked");
  const live = await get<Page<ApiOrder>>("/api/listings?limit=200");
  expect(live.items.some((x) => x.address.toLowerCase() === s.accounts.royaltyBlocked.toLowerCase())).toBe(false);
});
