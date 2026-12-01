// Spec/preset builders and call builders for every write the app makes. Call builders return
// viem/wagmi `writeContract` parameters (or a plain value transfer) so the same objects are
// simulated, estimated, sent and tested. Preset builders assemble an `OrderSpec` and validate
// user input at the trust boundary before any transaction is prepared.
//
// Owned orders (D514): `Market.create(spec, owner)` deploys and activates in one call and returns
// the order address; there is no salt or predicted address. Backing comes in during activation:
// the issuer approves the action for its token (sale, covered) or for the target (reserved), or
// sends ETH with creation (bid).
import { zeroAddress, type Address, type Hex } from "viem";
import { acquireAndExecuteAbi, marketAbi, orderAbi } from "./abis";
import type { Deployment } from "./addresses";
import {
  encodeBidConfig, encodeCoveredConfig, encodeReservedConfig, encodeSaleConfig,
  saleInput, bidInput, coveredInput, type OrderSpec, type Schedule,
} from "./config";
import { erc721Abi } from "./erc721";

export class SpecError extends Error {}

/** A schedule's time window must be sane and, for a timed order, end before the deadline. */
function checkSchedule(s: Schedule, deadline: bigint) {
  if (s.startTime > s.endTime) throw new SpecError("The price schedule ends before it starts.");
  if (deadline !== 0n && deadline <= s.startTime) throw new SpecError("The deadline is at or before the schedule start.");
}

// ---- spec presets ----

export type SaleArgs = {
  nft: Address; tokenId: bigint; schedule: Schedule; maxRoyaltyBps: number; deadline?: bigint; maxFeeBps?: number;
};
/** A sale of one ERC721 (or Actions token) through ExchangeAction. Anyone may buy; the proceeds go
 * to the order's owner at execution. */
export function saleSpec(d: Deployment, a: SaleArgs): OrderSpec {
  const deadline = a.deadline ?? 0n;
  checkSchedule(a.schedule, deadline);
  if (a.maxRoyaltyBps > 10_000) throw new SpecError("maxRoyaltyBps cannot exceed 100%.");
  const config = encodeSaleConfig({
    nft: a.nft, tokenId: a.tokenId, schedule: a.schedule, maxFeeBps: a.maxFeeBps ?? 100, maxRoyaltyBps: a.maxRoyaltyBps,
  });
  return { action: req(d.exchange, "exchange"), deadline, config };
}

export type BidArgs = {
  nft: Address; schedule: Schedule; maxExecutions: bigint;
  anyToken: boolean; tokenId?: bigint; isActionsCollection?: boolean; minActionTimeLeft?: bigint;
  deadline?: bigint; maxFeeBps?: number;
};
/** A bid funded by the order's ETH balance; each bought token goes to the order's owner. An
 * ordinary NFT bid requires minActionTimeLeft 0; only an Actions-collection bid may set it (and
 * may not be collection-wide). */
export function bidSpec(d: Deployment, a: BidArgs): OrderSpec {
  const deadline = a.deadline ?? 0n;
  checkSchedule(a.schedule, deadline);
  if (a.maxExecutions <= 0n) throw new SpecError("A bid must allow at least one execution.");
  if (a.anyToken && a.tokenId && a.tokenId !== 0n) throw new SpecError("A collection-wide bid cannot also name a token.");
  if (!a.anyToken && a.tokenId === undefined) throw new SpecError("A single-token bid needs a token id.");
  const minLeft = a.minActionTimeLeft ?? 0n;
  if (a.isActionsCollection) {
    if (a.anyToken) throw new SpecError("Collection-wide bids on Actions tokens are not allowed.");
  } else if (minLeft !== 0n) {
    throw new SpecError("minActionTimeLeft must be 0 for an ordinary NFT bid.");
  }
  const config = encodeBidConfig({
    nft: a.nft, anyToken: a.anyToken, tokenId: a.anyToken ? 0n : a.tokenId!, schedule: a.schedule,
    maxFeeBps: a.maxFeeBps ?? 100, maxExecutions: a.maxExecutions, minActionTimeLeft: a.isActionsCollection ? minLeft : 0n,
  });
  return { action: req(d.exchange, "exchange"), deadline, config };
}

export type CoveredArgs = { nft: Address; tokenId: bigint; price: bigint; maxRoyaltyBps: number; deadline?: bigint };
/** A fixed-price purchase of one escrowed ERC721 that only the owner may execute (no trading fee).
 * The price is credited to the issuer; the NFT returns to the issuer if the order ends unused. */
export function coveredSpec(d: Deployment, a: CoveredArgs): OrderSpec {
  if (a.maxRoyaltyBps > 10_000) throw new SpecError("maxRoyaltyBps cannot exceed 100%.");
  const config = encodeCoveredConfig({ nft: a.nft, tokenId: a.tokenId, price: a.price, maxRoyaltyBps: a.maxRoyaltyBps });
  return { action: req(d.coveredNFTPurchase, "coveredNFTPurchase"), deadline: a.deadline ?? 0n, config };
}

export type ReservedArgs = {
  target: Address; operation: Hex; price: bigint; targetValue: bigint; ownerOnly?: boolean; deadline?: bigint;
};
/** An order that executes one operation the target reserves for it during creation. The issuer
 * must first authorize ReservedAction on the target (Artwork: approve it for the token). */
export function reservedSpec(d: Deployment, a: ReservedArgs): OrderSpec {
  if (a.operation === "0x" || a.operation.length <= 2) throw new SpecError("The reserved operation is empty.");
  if (a.targetValue > a.price) throw new SpecError("targetValue cannot exceed price.");
  const config = encodeReservedConfig({
    target: a.target, operation: a.operation, price: a.price, targetValue: a.targetValue, ownerOnly: a.ownerOnly ?? false,
  });
  return { action: req(d.reservedAction, "reservedAction"), deadline: a.deadline ?? 0n, config };
}

const req = (a: Address | undefined, name: string): Address => {
  if (!a) throw new SpecError(`Deployment is missing ${name}.`);
  return a;
};

// ---- creation ----
/** Create and activate one order issued by the caller and owned by `owner` (zero: the caller). */
export const create = (d: Deployment, spec: OrderSpec, value = 0n, owner: Address = zeroAddress) =>
  ({ address: d.market, abi: marketAbi, functionName: "create", args: [spec, owner], value }) as const;
/** Create many orders issued by the caller and owned by `owner`, all or nothing. No ETH. */
export const createMany = (d: Deployment, specs: readonly OrderSpec[], owner: Address = zeroAddress) =>
  ({ address: d.market, abi: marketAbi, functionName: "createMany", args: [specs, owner] }) as const;

// ---- lifecycle ----
/** The owner ends a live order. */
export const cancel = (order: Address) => ({ address: order, abi: orderAbi, functionName: "cancel", args: [] }) as const;
export const finalizeExpiry = (order: Address) => ({ address: order, abi: orderAbi, functionName: "finalizeExpiry", args: [] }) as const;

// ---- execution ----
/** Buy from a sale: `execute(saleInput)`, sending `maxPrice`; the excess returns to the buyer. */
export const buy = (order: Address, recipient: Address, maxPrice: bigint, minActionTimeLeft = 0n) =>
  ({ address: order, abi: orderAbi, functionName: "execute", args: [saleInput(recipient, maxPrice, minActionTimeLeft)], value: maxPrice }) as const;

/** Sell into a bid: `execute(bidInput)`, no ETH. The seller must have approved ExchangeAction. */
export const sellToBid = (order: Address, tokenId: bigint, minProceeds: bigint, proceedsTo: Address) =>
  ({ address: order, abi: orderAbi, functionName: "execute", args: [bidInput(tokenId, minProceeds, proceedsTo)], value: 0n }) as const;

/** Execute a fixed-price purchase (owner only): `execute(coveredInput)`, sending the exact `price`. */
export const exerciseCovered = (order: Address, recipient: Address, price: bigint) =>
  ({ address: order, abi: orderAbi, functionName: "execute", args: [coveredInput(recipient)], value: price }) as const;

/** Execute a reserved action: `execute(input)`, sending the exact `price`. */
export const executeReserved = (order: Address, input: Hex, price: bigint) =>
  ({ address: order, abi: orderAbi, functionName: "execute", args: [input], value: price }) as const;

// ---- approvals: always to an action, NEVER to an order (A1). ExchangeAction uses them for bid
// fills and to move a seller's token into its own listing at creation; CoveredNFTPurchase to move
// an issuer's token into its own order (D513); ReservedAction to have the target reserve for the
// issuer's own order (D514). ----
/** Let `operator` (an action) move the caller's tokens of `nft`, as above. */
export const approveAll = (nft: Address, operator: Address) =>
  ({ address: nft, abi: erc721Abi, functionName: "setApprovalForAll", args: [operator, true] }) as const;
/** Let `operator` (an action) move one token. */
export const approveToken = (nft: Address, operator: Address, tokenId: bigint) =>
  ({ address: nft, abi: erc721Abi, functionName: "approve", args: [operator, tokenId] }) as const;
export const approveForBids = (d: Deployment, nft: Address, tokenId: bigint) =>
  ({ address: nft, abi: erc721Abi, functionName: "approve", args: [d.exchange!, tokenId] }) as const;
export const revokeTokenApproval = (nft: Address, tokenId: bigint) =>
  ({ address: nft, abi: erc721Abi, functionName: "approve", args: [zeroAddress, tokenId] }) as const;
export const revokeAllForBids = (d: Deployment, nft: Address) =>
  ({ address: nft, abi: erc721Abi, functionName: "setApprovalForAll", args: [d.exchange!, false] }) as const;

/** Transfer an order to a new owner by moving its Actions token (only while the order is live). */
export const transferAction = (d: Deployment, from: Address, to: Address, tokenId: bigint) =>
  ({ address: d.actions!, abi: erc721Abi, functionName: "transferFrom", args: [from, to, tokenId] }) as const;

// ---- funding, credits, recovery ----
/** Top up a bid order with plain ETH (`receive`). */
export const topUp = (order: Address, value: bigint) => ({ to: order, value }) as const;
/** Pay a beneficiary its reserved credit; destination fixed. Retryable, independent of termination. */
export const releaseCredit = (order: Address, beneficiary: Address) =>
  ({ address: order, abi: orderAbi, functionName: "releaseCredit", args: [beneficiary] }) as const;
/** A beneficiary sends its own credit anywhere. */
export const withdrawCredit = (order: Address, recipient: Address) =>
  ({ address: order, abi: orderAbi, functionName: "withdrawCredit", args: [recipient] }) as const;
/** The residual (owner when the order ended) takes uncredited ETH. */
export const withdrawSurplus = (order: Address, recipient: Address, amount: bigint) =>
  ({ address: order, abi: orderAbi, functionName: "withdrawSurplus", args: [recipient, amount] }) as const;
/** Backing cleanup of an ended order; the action decides what goes where (covered: always the issuer). */
export const release = (order: Address, recipient: Address, input: Hex = "0x") =>
  ({ address: order, abi: orderAbi, functionName: "release", args: [recipient, input] }) as const;

// ---- periphery / examples ----
export type AcquireParams = {
  listing: Address; account: Address; nft: Address; tokenId: bigint; executionPrice: bigint;
  activationTermsHash: Hex; maxPremium: bigint; maxTotal: bigint; recipient: Address; refundTo: Address; deadline: bigint;
};
/** Buy a listed covered order's Actions token and execute it atomically. Send `maxTotal`. */
export const acquireAndExecute = (d: Deployment, p: AcquireParams, value: bigint) =>
  ({ address: d.acquireAndExecute!, abi: acquireAndExecuteAbi, functionName: "acquireAndExecute", args: [p], value }) as const;

export type ContractCall =
  | ReturnType<typeof create> | ReturnType<typeof createMany>
  | ReturnType<typeof approveAll> | ReturnType<typeof approveToken>
  | ReturnType<typeof cancel> | ReturnType<typeof finalizeExpiry>
  | ReturnType<typeof buy> | ReturnType<typeof sellToBid>
  | ReturnType<typeof exerciseCovered> | ReturnType<typeof executeReserved>
  | ReturnType<typeof approveForBids> | ReturnType<typeof revokeTokenApproval> | ReturnType<typeof revokeAllForBids>
  | ReturnType<typeof transferAction> | ReturnType<typeof releaseCredit> | ReturnType<typeof withdrawCredit>
  | ReturnType<typeof withdrawSurplus> | ReturnType<typeof release> | ReturnType<typeof acquireAndExecute>;

/** Gas limit for a write: estimate plus 30%. An execution estimated at the quote block can take a
 * cheaper branch than at inclusion, and an exact limit then runs out of gas. Unused gas is free. */
export const gasWithHeadroom = (estimate: bigint) => (estimate * 13n) / 10n;
