// A seeded local market for owned orders (D514): sales, bids and a fixed-price covered purchase
// in several states, made with real transactions from Anvil's unlocked accounts. Used by
// `pnpm dev:chain` and (once migrated) the indexer and e2e suites.
import { encodeAbiParameters, getAddress, parseEther, type Address } from "viem";
import { fixedSchedule, type Schedule } from "../src/schedule";
import { artworkAbi } from "../src/abis";
import { artworkOperation } from "../src/config";
import * as tx from "../src/tx";
import { ACCOUNTS, mint, type Chain } from "./index";
import { createdOrder, send } from "./send";

const E = (s: string) => parseEther(s);
/** The account e2e tests and local development connect as. */
export const ME = ACCOUNTS[1];
export const SELLERS = [ACCOUNTS[2], ACCOUNTS[3]] as const;
export const BIDDERS = [ACCOUNTS[4], ACCOUNTS[5]] as const;

export async function seed(c: Chain) {
  const d = c.deployment;
  const col = c.collections!;
  const t = (await c.pub.getBlock()).timestamp;
  const day = 86_400n;

  const listSale = (from: Address, nft: Address, tokenId: bigint, schedule: Schedule, maxRoyaltyBps = 1000, deadline = 0n) =>
    listOn(c, from, nft, tokenId, schedule, maxRoyaltyBps, deadline);
  const makeBid = async (from: Address, nft: Address, schedule: Schedule, value: bigint, opts: { anyToken?: boolean; tokenId?: bigint; maxExecutions?: bigint; deadline?: bigint } = {}) => {
    const spec = tx.bidSpec(d, { nft, schedule, anyToken: opts.anyToken ?? true, tokenId: opts.tokenId, maxExecutions: opts.maxExecutions ?? 1n, deadline: opts.deadline ?? 0n });
    return createdOrder((await send(c, from, tx.create(d, spec, value))).receipt);
  };

  const d0 = await mint(c, col.driftlines, SELLERS[0], 6n);
  const d1 = await mint(c, col.driftlines, SELLERS[1], 4n);
  const dMe = await mint(c, col.driftlines, ME, 3n);
  const m0 = await mint(c, col.meridian, SELLERS[0], 4n);
  const mMe = await mint(c, col.meridian, ME, 3n);

  const orders = {
    fixed: await listSale(SELLERS[0], col.driftlines, d0, fixedSchedule(E("0.85"))),
    falling: await listSale(SELLERS[0], col.driftlines, d0 + 1n, { startPrice: E("2.4"), endPrice: E("0.8"), startTime: t, endTime: t + 3n * day }),
    rising: await listSale(SELLERS[1], col.driftlines, d1, { startPrice: E("1.52"), endPrice: E("2"), startTime: t, endTime: t + 5n * day }),
    meridian: await listSale(SELLERS[0], col.meridian, m0, fixedSchedule(E("0.78"))),
    myListing: await listSale(ME, col.meridian, mMe, { startPrice: E("1.5"), endPrice: E("1"), startTime: t, endTime: t + 7n * day }),

    collectionOffer: await makeBid(BIDDERS[0], col.driftlines, fixedSchedule(E("0.55")), E("3.85"), { maxExecutions: 7n }),
    tokenOffer: await makeBid(BIDDERS[0], col.driftlines, fixedSchedule(E("1.05")), E("1.05"), { anyToken: false, tokenId: d0 + 1n, deadline: t + 2n * day }),
    myOffer: await makeBid(ME, col.driftlines, fixedSchedule(E("0.58")), E("2.9"), { maxExecutions: 5n, deadline: t + 7n * day }),
  };

  // History: one sale filled by a buyer.
  const buyer = BIDDERS[1];
  await send(c, buyer, tx.buy(orders.fixed, buyer, E("0.85")));

  // --- A covered purchase, its Actions-token resale (both executed), and a reserved Artwork
  //     action. ---
  const accounts = await seedActionAccounts(c, col, buyer, t);

  return { orders, collections: col, me: ME, holdings: { dMe, mMe }, accounts };
}

/**
 * A covered purchase (issued by SELLERS[0]) whose Actions token is listed for a 0.2 ETH premium,
 * bought and executed by `buyer` for its separate 0.5 ETH execution price; plus a reserved Artwork
 * palette change (issued and executed by SELLERS[1]) that credits its surplus.
 */
async function seedActionAccounts(c: Chain, col: NonNullable<Chain["collections"]>, buyer: Address, t: bigint) {
  const d = c.deployment;
  const far = t + 60n * 86_400n;
  const issuer = SELLERS[0];

  // Covered purchase over a fresh meridian token (2.5% royalty); its Actions token goes to the issuer.
  const nftId = await mint(c, col.meridian, issuer, 1n);
  const price = E("0.5");
  await send(c, issuer, tx.approveToken(col.meridian, d.coveredNFTPurchase!, nftId));
  const coveredSpec = tx.coveredSpec(d, { nft: col.meridian, tokenId: nftId, price, maxRoyaltyBps: 1000, deadline: far });
  const covered = createdOrder((await send(c, issuer, tx.create(d, coveredSpec))).receipt);

  // List the Actions token for a 0.2 ETH premium, separate from the 0.5 ETH execution price.
  const premium = E("0.2");
  const actionTokenId = BigInt(covered);
  const coveredListing = await listOn(c, issuer, d.actions!, actionTokenId, fixedSchedule(premium), 0);

  // Buyer acquires the Actions token (premium) then executes the covered purchase (execution price).
  await send(c, buyer, tx.buy(coveredListing, buyer, premium));
  await send(c, buyer, tx.exerciseCovered(covered, buyer, price));

  // Reserved Artwork action: mint, approve ReservedAction for the token, create (which reserves), execute.
  let reserved: Address | undefined;
  let artworkTokenId: bigint | undefined;
  if (c.artwork) {
    const exec = SELLERS[1];
    const artTokenId = 1n;
    await mintArtwork(c, c.artwork, exec, artTokenId);
    const kind = 0; // palette
    const allowed = 1n << 3n; // choice 3
    const operation = artworkOperation(artTokenId, kind, allowed);
    await send(c, exec, tx.approveToken(c.artwork, d.reservedAction!, artTokenId));
    const resSpec = tx.reservedSpec(d, { target: c.artwork, operation, price: E("0.1"), targetValue: E("0.05"), deadline: far });
    reserved = createdOrder((await send(c, exec, tx.create(d, resSpec))).receipt);
    await send(c, exec, tx.executeReserved(reserved, encodeAbiParameters([{ type: "uint8" }], [3]), E("0.1")));
    artworkTokenId = artTokenId;
  }

  // A sale with maxRoyaltyBps=0 on a royalty collection (driftlines, 5%). It activates fine, but
  // every buy reverts RoyaltyAboveLimit, so the indexer poll must mark it blocked (quote() does
  // not apply maxRoyaltyBps).
  const blockedNftId = await mint(c, col.driftlines, SELLERS[1], 1n);
  const royaltyBlocked = await listOn(c, SELLERS[1], col.driftlines, blockedNftId, fixedSchedule(E("1.3")), 0);

  return { covered, coveredListing, coveredNftId: nftId, actionTokenId, premium, executionPrice: price, reserved, artwork: c.artwork, artworkTokenId, royaltyBlocked };
}

/** A listing is one approval to ExchangeAction for the token, then one create that pulls it in. */
async function listOn(c: Chain, from: Address, nft: Address, tokenId: bigint, schedule: Schedule, maxRoyaltyBps = 1000, deadline = 0n) {
  const d = c.deployment;
  await send(c, from, tx.approveToken(nft, d.exchange!, tokenId));
  const spec = tx.saleSpec(d, { nft, tokenId, schedule, maxRoyaltyBps, deadline });
  return createdOrder((await send(c, from, tx.create(d, spec))).receipt);
}

/** Mint an Artwork token to `to` by impersonating its fixed artist (local setup only). */
async function mintArtwork(c: Chain, artwork: Address, to: Address, tokenId: bigint) {
  const artist = getAddress("0xCB43078C32423F5348Cab5885911C3B5faE217F9");
  await c.test.setBalance({ address: artist, value: parseEther("1") });
  await c.test.impersonateAccount({ address: artist });
  const hash = await c.wallet(artist).writeContract({ address: artwork, abi: artworkAbi, functionName: "mint", args: [to, tokenId], account: artist, chain: c.chain });
  await c.pub.waitForTransactionReceipt({ hash });
  await c.test.stopImpersonatingAccount({ address: artist });
}
