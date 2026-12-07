// Steps for every write the app makes, in the owned-order model (D514, ACTIONS.md). Every step
// re-reads and authenticates the chain before building its call: an address from the indexer only
// says which order to look at. `readOrder` proves provenance (Market.isOrder), reads `config()` on
// chain and checks the bound action's code hash, so an indexer-supplied address is never trusted
// for provenance. Eligibility (deadline, custody, funding, ownership) is checked against fresh chain
// state — block.timestamp, not wall clock or the possibly-lagging indexer.
//
// `Market.create(spec, owner)` deploys and activates an order in one transaction and returns its
// address; `createMany(specs, owner)` does many at once. There is no salt and no predicted address:
// the created order's address is read back from the Market `Created` log (`createdOrders`). Backing
// comes in during creation — the issuer approves the action for its NFT (sale) or the
// ReservedAction for the target token (reserved), or sends ETH with creation (bid). A sale sells its
// order's Actions token (D516): buying claims the NFT by default, or keeps the order's Actions token.
import {
  OrderState, askOf, decodeExchangeConfig, isExpiredAt, isSaleConfig,
  newOrderFeeBps, orderFeeBps, priceAt, quoteExchange, readOrder, refusesEth, royaltyOf,
  sameAddress, saleInput, SaleMode, bidInput, split, tx, erc721Abi, artworkChoiceInput, artworkOperation,
  artworkAbi, decodeRevert, marketAbi,
  type ActionKind, type ApiOrder, type Deployment, type OrderInfo, type OrderSpec, type Quote, type Schedule,
} from "@market/protocol";
import { decodeAbiParameters, keccak256, parseEventLogs, type Address, type Hex, type PublicClient, type TransactionReceipt } from "viem";
import { DEPLOYMENT as d, IS_ACTIONS } from "@/lib/deployment";
import { buyMaxPrice, acceptFloorPrice } from "@/lib/orderDisplay";
import { Stop, type Step } from "./txflow";

const head = async (pub: PublicClient) => (await pub.getBlock()).timestamp;
const ownerOf = (pub: PublicClient, nft: Address, id: bigint) =>
  pub.readContract({ address: nft, abi: erc721Abi, functionName: "ownerOf", args: [id] }).catch(() => null);
const getApproved = (pub: PublicClient, nft: Address, id: bigint) =>
  pub.readContract({ address: nft, abi: erc721Abi, functionName: "getApproved", args: [id] }).catch(() => null);
const isApprovedForAll = (pub: PublicClient, nft: Address, owner: Address, operator: Address) =>
  pub.readContract({ address: nft, abi: erc721Abi, functionName: "isApprovedForAll", args: [owner, operator] }).catch(() => false);

const requireActions = () => {
  if (!IS_ACTIONS) throw new Stop("This release does not use the owned-order model.");
};

/** Order addresses from the Market `Created` logs of a run's receipts (optionally one issuer).
 * Owned orders have no predicted address, so the UI reads the new order back from the receipt. */
export function createdOrders(receipts: readonly TransactionReceipt[], issuer?: Address): Address[] {
  const logs = receipts.flatMap((r) => r.logs).filter((l) => sameAddress(l.address, d.market));
  const events = parseEventLogs({ abi: marketAbi, eventName: "Created", logs });
  return events
    .filter((e) => !issuer || sameAddress((e.args as { issuer?: Address }).issuer ?? null, issuer))
    .map((e) => (e.args as { order: Address }).order);
}
export const createdOrder = (receipts: readonly TransactionReceipt[], issuer?: Address): Address | null =>
  createdOrders(receipts, issuer)[0] ?? null;

/** Name the cause when an execution reverts with no decodable error: a party refusing ETH blocks
 * settlement (a fee or royalty recipient that reverts on receive). */
async function explainRefusal(pub: PublicClient, order: Address, q: Quote) {
  if (q.royalty > 0n && (await refusesEth(pub, order, q.royaltyTo, q.royalty)))
    throw new Stop("The royalty receiver for this collection refuses ETH, so it can't be traded right now.");
  if (q.fee > 0n && (await refusesEth(pub, order, q.feeTo, q.fee)))
    throw new Stop("Trading is paused: the fee recipient refuses ETH.");
}

// ------------------------------------------------------------------------------------------------
// Creation.
// Sale orders escrow an NFT (or another order's Actions token). The issuer approves the action once per
// collection; creation then moves the token from the issuer into its own order (D513), so each
// listing is one `create` and many are one `createMany`. A bid needs no custody: it is created and
// funded in a single call. Every created order is owned by its issuer (owner defaults to the caller).

export type EscrowKind = Extract<ActionKind, "sale">;
export type ListItem = { spec: OrderSpec; tokenId: bigint };

/** Listings per createMany. One measured 1,563,120 gas on Sepolia and about 340k on mainnet; the
 * counts keep a transaction under the 16,777,216 per-transaction gas cap.
 * ponytail: per-chain constant, size from simulated gas if another chain prices creation differently. */
export const LISTINGS_PER_TX = d.chainId === 11155111 ? 8 : 40;

const operatorOf = (_kind: EscrowKind) => d.exchange!;

/** Whether `owner` has approved the action that escrows `kind` orders for all of `nft`. */
export const isApprovedToList = (pub: PublicClient, nft: Address, owner: Address, kind: EscrowKind) =>
  isApprovedForAll(pub, nft, owner, operatorOf(kind));

/**
 * Approve the collection once (omitted when `approved`), then list in chunks of LISTINGS_PER_TX.
 * Batching wallets send the approval with the first chunk. Every step re-reads the chain: a chunk
 * is done once none of its tokens are still in the issuer's wallet (each has been escrowed into its
 * own order), and a token that is no longer held — already listed, or moved away — is left out
 * rather than recreated.
 */
export function listingSteps(nft: Address, kind: EscrowKind, items: ListItem[], approved: boolean, label: (id: bigint) => string): Step[] {
  const operator = operatorOf(kind);
  const heldByIssuer = async (pub: PublicClient, account: Address, tokenId: bigint) =>
    sameAddress(await ownerOf(pub, nft, tokenId), account);
  const steps: Step[] = [];
  if (!approved)
    steps.push({
      key: "approve",
      label: kind === "sale" ? "Allow listing from this collection" : "Allow purchases from this collection",
      group: 0,
      done: async ({ pub, account }) => !!(await isApprovedToList(pub, nft, account, kind)),
      call: async () => {
        requireActions();
        return tx.approveAll(nft, operator);
      },
    });
  for (let c = 0; c * LISTINGS_PER_TX < items.length; c++) {
    const chunk = items.slice(c * LISTINGS_PER_TX, (c + 1) * LISTINGS_PER_TX);
    const what = kind === "sale" ? "listing" : "purchase";
    steps.push({
      key: `list:${c}`,
      label: chunk.length === 1 ? `Create the ${what} for ${label(chunk[0]!.tokenId)}` : `List ${chunk.map((x) => label(x.tokenId)).join(", ")}`,
      group: c,
      done: async ({ pub, account }) => {
        for (const it of chunk) if (await heldByIssuer(pub, account, it.tokenId)) return false;
        return true;
      },
      call: async ({ pub, account, batch }) => {
        requireActions();
        const todo: ListItem[] = [];
        for (const it of chunk) if (await heldByIssuer(pub, account, it.tokenId)) todo.push(it);
        if (!todo.length) throw new Stop("Already listed.");
        if (!batch && !(await isApprovedToList(pub, nft, account, kind))) {
          for (const it of todo) {
            if (!sameAddress(await getApproved(pub, nft, it.tokenId), operator)) throw new Stop("Allow this collection first.");
          }
        }
        return todo.length === 1 ? tx.create(d, todo[0]!.spec) : tx.createMany(d, todo.map((x) => x.spec));
      },
    });
  }
  return steps;
}

/** A funded bid: create and fund in one call (no custody needed). */
export function bidSteps(spec: OrderSpec, value: bigint): Step[] {
  return [
    {
      key: "create",
      label: "Create and fund the offer",
      call: async () => {
        requireActions();
        return tx.create(d, spec, value);
      },
    },
  ];
}

// ------------------------------------------------------------------------------------------------
// Execution.

/** Buy from a sale listing. `claim` (the default) delivers the NFT in the same execution; without
 * it the buyer receives only the listing order's Actions token and the NFT stays in the order. A
 * nested sale (the item is another order's Actions token) always claims. For an ordinary NFT
 * `minActionTimeLeft` must be 0. */
export function buySteps(o: ApiOrder, minActionTimeLeft = 0n, claim = true): Step[] {
  return [
    {
      key: "buy",
      label: claim ? "Buy" : "Buy the Actions token",
      call: async ({ pub, account, batch }) => {
        requireActions();
        const info = await readOrder(pub, d, o.address, { kind: "sale" });
        if (!info.isLive) throw new Stop("This listing has sold, expired or been cancelled.");
        if (info.isExpired || isExpiredAt(info.deadline, await head(pub))) throw new Stop("This listing has reached its deadline.");
        if (sameAddress(info.owner, account)) throw new Stop("This is your listing.");
        const cfg = decodeExchangeConfig(info.config);
        if (!isSaleConfig(cfg)) throw new Stop("This order is not a sale.");
        if (!sameAddress(await ownerOf(pub, cfg.nft, cfg.tokenId), o.address)) throw new Stop("This listing doesn't hold its NFT.");
        const ask = await askOf(pub, d, o.address);
        if (!ask.active) throw new Stop("This listing is not for sale right now.");
        const mode = claim || sameAddress(cfg.nft, d.actions) ? SaleMode.BuyAndClaim : SaleMode.Buy;
        const maxPrice = buyMaxPrice(ask.schedule, await head(pub));
        const q = await quoteExchange(pub, d, o.address, saleInput(mode, account, maxPrice, minActionTimeLeft));
        const call = mode === SaleMode.BuyAndClaim
          ? tx.buy(o.address, account, maxPrice, minActionTimeLeft)
          : tx.buyActionsToken(o.address, account, maxPrice, minActionTimeLeft);
        if (!batch) await pub.simulateContract({ ...call, account }).catch(async (e) => {
          if (decodeRevert(e).name === "Unknown") await explainRefusal(pub, o.address, q);
          throw e;
        });
        return call;
      },
    },
  ];
}

/** The owner of a sale order's Actions token claims its NFT, free; the order completes. */
export function claimSteps(o: ApiOrder, recipient?: Address): Step[] {
  return [
    {
      key: "claim",
      label: `Claim ${o.collectionName ?? ""} #${o.tokenId}`.replace("  ", " "),
      done: async ({ pub }) => {
        const info = await readOrder(pub, d, o.address).catch(() => null);
        return !!info && info.state > OrderState.Live;
      },
      call: async ({ pub, account }) => {
        requireActions();
        const info = await readOrder(pub, d, o.address, { kind: "sale" });
        if (!info.isLive) throw new Stop("This order has ended.");
        if (info.isExpired || isExpiredAt(info.deadline, await head(pub))) throw new Stop("This order has expired. Claim the NFT instead.");
        if (!sameAddress(info.owner, account)) throw new Stop("Only the owner of this order's Actions token can claim it.");
        return tx.claim(o.address, recipient ?? account);
      },
    },
  ];
}

/** The owner of a sale order's Actions token sets its asking price. */
export function setAskSteps(o: ApiOrder, schedule: Schedule, expiry: bigint, maxRoyaltyBps: number): Step[] {
  return [
    {
      key: "setAsk",
      label: "Set the price",
      call: async ({ pub, account }) => {
        requireActions();
        const info = await readOrder(pub, d, o.address, { kind: "sale" });
        if (!info.isLive) throw new Stop("This order has ended.");
        if (!sameAddress(info.owner, account)) throw new Stop("Only the owner of this order's Actions token can set its price.");
        if (schedule.startTime > schedule.endTime) throw new Stop("The price schedule ends before it starts.");
        if (expiry !== 0n && expiry <= (await head(pub))) throw new Stop("The price would already have expired.");
        if (maxRoyaltyBps > 10_000) throw new Stop("The royalty limit cannot exceed 100%.");
        return tx.setAsk(d, o.address, schedule, expiry, maxRoyaltyBps);
      },
    },
  ];
}

/** The owner of a sale order's Actions token takes it off sale; the NFT stays in the order. */
export function cancelAskSteps(o: ApiOrder): Step[] {
  return [
    {
      key: "cancelAsk",
      label: "Unlist",
      call: async ({ pub, account }) => {
        requireActions();
        const info = await readOrder(pub, d, o.address, { kind: "sale" });
        if (!info.isLive) throw new Stop("This order has ended.");
        if (!sameAddress(info.owner, account)) throw new Stop("Only the owner of this order's Actions token can do that.");
        return tx.cancelAsk(d, o.address);
      },
    },
  ];
}

/** Advisory split for accepting a bid with `tokenId` now. */
export async function acceptQuote(pub: PublicClient, o: ApiOrder, tokenId: bigint) {
  const info = await readOrder(pub, d, o.address, { kind: "bid" });
  const cfg = decodeExchangeConfig(info.config);
  const floor = acceptFloorPrice(cfg.schedule, await head(pub));
  const q = await quoteExchange(pub, d, o.address, bidInput(tokenId, 0n, info.owner ?? info.issuer));
  const feeBps = orderFeeBps(info);
  // The floor-at-headroom price with the live royalty, so the figure never overstates proceeds.
  return { ...split(floor, feeBps, q.royalty), feeBps, quote: q };
}

export const isApprovedForBids = async (pub: PublicClient, nft: Address, owner: Address, tokenId: bigint) =>
  sameAddress(await getApproved(pub, nft, tokenId), d.exchange!) ||
  (await isApprovedForAll(pub, nft, owner, d.exchange!));

/** Accept an incoming bid: approve ExchangeAction (A1 — the approval goes to the action, never the
 * order), then sell the named token into the bid for at least the headroom-floor proceeds. */
export function acceptSteps(o: ApiOrder, tokenId: bigint, tokenLabel: string): Step[] {
  const nft = o.nft!;
  return [
    {
      key: "approve",
      label: `Allow offers to take ${tokenLabel}`,
      done: ({ pub, account }) => isApprovedForBids(pub, nft, account, tokenId),
      call: async ({ pub, account }) => {
        requireActions();
        if (!sameAddress(await ownerOf(pub, nft, tokenId), account)) throw new Stop(`You no longer hold ${tokenLabel}.`);
        return tx.approveForBids(d, nft, tokenId);
      },
    },
    {
      key: "sell",
      label: `Accept the offer for ${tokenLabel}`,
      call: async ({ pub, account, batch }) => {
        requireActions();
        const info = await readOrder(pub, d, o.address, { kind: "bid" });
        if (!info.isLive) throw new Stop("This offer is closed.");
        if (info.isExpired || isExpiredAt(info.deadline, await head(pub))) throw new Stop("This offer has reached its deadline.");
        if (sameAddress(info.owner, account)) throw new Stop("This is your offer.");
        const { proceeds, quote } = await acceptQuote(pub, o, tokenId);
        const call = tx.sellToBid(o.address, tokenId, proceeds, account);
        if (!batch) await pub.simulateContract({ ...call, account }).catch(async (e) => {
          if (decodeRevert(e).name === "Unknown") await explainRefusal(pub, o.address, quote);
          throw e;
        });
        return call;
      },
    },
  ];
}

/** Execute a reserved action: pay exactly `price`, run the reserved operation. */
export function executeReservedSteps(o: ApiOrder, input: Hex, price: bigint): Step[] {
  return [
    {
      key: "execute",
      label: "Use the reserved action",
      call: async ({ pub }) => {
        requireActions();
        const info = await readOrder(pub, d, o.address, { kind: "reserved" });
        if (!info.isLive) throw new Stop("This reserved action is no longer live.");
        if (info.isExpired || isExpiredAt(info.deadline, await head(pub))) throw new Stop("This reserved action has reached its deadline.");
        return tx.executeReserved(o.address, input, price);
      },
    },
  ];
}

// ------------------------------------------------------------------------------------------------
// Termination, recovery, credits.

/** End a live order and recover its backing. A live sale's owner claims the NFT in one execution;
 * past the deadline the order is finalized and the NFT released. A bid is cancelled and its free
 * ETH withdrawn. Each step resumes independently (D15), so a failed release stays retryable. */
export function cancelSteps(o: ApiOrder): Step[] {
  const kind = o.kind;
  const close: Step = {
    key: "close",
    label: kind === "bid" ? "Cancel the offer" : kind === "sale" ? "End the listing" : "Cancel the order",
    // Ends the order: `cancel` before the deadline (owner only), `finalizeExpiry` after it (anyone;
    // cancel reverts past the deadline, and release / withdrawSurplus revert while still Live).
    done: async ({ pub }) => {
      const info = await readOrder(pub, d, o.address).catch(() => null);
      return !!info && info.state > OrderState.Live;
    },
    call: async ({ pub, account }) => {
      requireActions();
      const info = await readOrder(pub, d, o.address);
      if (isExpiredAt(info.deadline, await head(pub))) return tx.finalizeExpiry(o.address);
      if (!sameAddress(info.owner, account)) throw new Stop("Only the order's owner can cancel it.");
      // A sale's owner takes the NFT back by claiming it: one execution instead of cancel + release.
      return kind === "sale" ? tx.claim(o.address, account) : tx.cancel(o.address);
    },
  };
  // Reserved and unrecognised orders hold no NFT: ending them is the whole step; free ETH is then
  // withdrawn with withdrawSurplusSteps.
  if (kind !== "bid" && kind !== "sale") return [close];
  if (kind === "bid") {
    const withdraw: Step = {
      key: "withdraw",
      label: "Withdraw unspent ETH",
      done: async ({ pub }) => {
        const info = await readOrder(pub, d, o.address).catch(() => null);
        return !!info && info.freeBalance === 0n;
      },
      call: async ({ pub, account }) => {
        const info = await readOrder(pub, d, o.address);
        if (info.isLive) throw new Stop("Cancel the offer before withdrawing.");
        if (!sameAddress(info.residual, account)) throw new Stop("Only the order's owner when it ended can withdraw.");
        if (info.freeBalance === 0n) throw new Stop("No free ETH to withdraw.");
        return tx.withdrawSurplus(o.address, account, info.freeBalance);
      },
    };
    return [close, withdraw];
  }
  const nft = o.nft!;
  const tokenId = BigInt(o.tokenId ?? "0");
  const listedIsActions = !!d.actions && sameAddress(nft, d.actions);
  // When the listed NFT is another order's Actions token, the token id is that inner order's
  // address. Outer release then depends on the inner order: live or executed, its Actions token
  // comes back; expired (finalized or not), outer release finalizes it and, for an inner sale,
  // releases the inner NFT. An expired inner bid or reserved order holds no NFT to release; its
  // ETH is forwarded to this order and withdrawn below.
  const inner = listedIsActions ? (`0x${tokenId.toString(16).padStart(40, "0")}` as Address) : null;
  const readInner = (pub: PublicClient) => (inner ? readOrder(pub, d, inner).catch(() => null) : Promise.resolve(null));
  const expiredInner = (i: OrderInfo | null) =>
    !!i && (i.state === OrderState.Expired || (i.state === OrderState.Live && i.isExpired));
  const innerSaleNft = (i: OrderInfo) => {
    const c = decodeExchangeConfig(i.config);
    return isSaleConfig(c) ? c : null;
  };
  // Whether outer release has nothing left to do.
  const released = async (pub: PublicClient) => {
    const i = await readInner(pub);
    if (expiredInner(i)) {
      const c = i!.kind === "sale" ? innerSaleNft(i!) : null;
      if (!c) return true;
      return !sameAddress(await ownerOf(pub, c.nft, c.tokenId).catch(() => null), i!.address);
    }
    if (i && i.state !== OrderState.Live && i.state !== OrderState.Completed) return true;
    return !sameAddress(await ownerOf(pub, nft, tokenId).catch(() => null), o.address);
  };
  const release: Step = {
    key: "release",
    label: `Claim ${o.collectionName ?? ""} #${o.tokenId}`.replace("  ", " "),
    done: async ({ pub }) => released(pub),
    skippedNote: listedIsActions ? "Nothing to claim." : "The order no longer holds the NFT. Nothing to claim.",
    call: async ({ pub, account }) => {
      const info = await readOrder(pub, d, o.address);
      if (info.isLive) throw new Stop("Cancel the order before claiming the NFT.");
      if (!sameAddress(info.residual, account)) throw new Stop("Only the order's owner when it ended can claim.");
      if (await released(pub)) throw new Stop("Nothing to claim.");
      return tx.release(o.address, account);
    },
  };
  if (!inner) return [close, release];
  // The inner order's free ETH: finalize it if its deadline passed (outer release already does
  // this for an inner sale), forward it here, withdraw. Separate groups: in an atomic flow each
  // group is prepared after the previous one landed.
  const finalizeInner: Step = {
    key: "finalizeInner",
    label: "Close the expired inner order",
    group: 1,
    done: async ({ pub }) => {
      const i = await readInner(pub);
      return !i || i.kind === "sale" || i.state !== OrderState.Live || !i.isExpired;
    },
    call: async () => tx.finalizeExpiry(inner),
  };
  const forwardable = (i: OrderInfo | null) =>
    !!i && (expiredInner(i) || i.state === OrderState.Completed) && i.freeBalance > 0n &&
    sameAddress(i.state === OrderState.Live ? i.owner : i.residual, o.address);
  const forward: Step = {
    key: "forward",
    label: "Move the inner order's ETH to this listing",
    group: 2,
    done: async ({ pub }) => !forwardable(await readInner(pub)),
    call: async () => tx.forwardSurplus(inner),
  };
  const withdraw: Step = {
    key: "withdraw",
    label: "Withdraw ETH",
    group: 3,
    done: async ({ pub }) => {
      const [info, i] = await Promise.all([readOrder(pub, d, o.address).catch(() => null), readInner(pub)]);
      return (info?.freeBalance ?? 0n) === 0n && !forwardable(i);
    },
    call: async ({ pub, account }) => {
      const info = await readOrder(pub, d, o.address);
      if (info.isLive) throw new Stop("Cancel the order before withdrawing.");
      if (!sameAddress(info.residual, account)) throw new Stop("Only the order's owner when it ended can withdraw.");
      if (info.freeBalance === 0n) throw new Stop("No free ETH to withdraw.");
      return tx.withdrawSurplus(o.address, account, info.freeBalance);
    },
  };
  return [close, release, finalizeInner, forward, withdraw];
}

/** Finalize a passed deadline (anyone may call), moving a live order to Expired. */
export function finalizeExpirySteps(o: ApiOrder): Step[] {
  return [{
    key: "finalize",
    label: "Close the expired order",
    done: async ({ pub }) => {
      const info = await readOrder(pub, d, o.address).catch(() => null);
      return !!info && info.state > OrderState.Live;
    },
    call: async ({ pub }) => {
      requireActions();
      const info = await readOrder(pub, d, o.address);
      if (!isExpiredAt(info.deadline, await head(pub))) throw new Stop("This order has not reached its deadline.");
      if (info.state > OrderState.Live) throw new Stop("This order is already terminal.");
      return tx.finalizeExpiry(o.address);
    },
  }];
}

/** Authenticated collateral recovery: the residual beneficiary releases the backing to a recipient.
 * Independent of termination success, so it is retryable after a failed cancel. */
export function releaseSteps(o: ApiOrder, recipient: Address): Step[] {
  return [{
    key: "release",
    label: "Release the reservation",
    call: async ({ pub, account }) => {
      requireActions();
      const info = await readOrder(pub, d, o.address);
      if (info.isLive) throw new Stop("The order is still live; release it after it ends.");
      if (!sameAddress(info.residual, account)) throw new Stop("Only the order's owner when it ended can release it.");
      return tx.release(o.address, recipient);
    },
  }];
}

/** Pay a beneficiary its reserved credit (anyone may trigger; destination fixed). Retryable and
 * independent of termination. */
export function releaseCreditSteps(o: ApiOrder, beneficiary: Address): Step[] {
  return [{ key: "releaseCredit", label: "Withdraw the payment", call: async () => { requireActions(); return tx.releaseCredit(o.address, beneficiary); } }];
}

/** A beneficiary sends its own credit to any recipient. */
export function withdrawCreditSteps(o: ApiOrder, recipient: Address): Step[] {
  return [{ key: "withdrawCredit", label: "Withdraw the payment", call: async () => { requireActions(); return tx.withdrawCredit(o.address, recipient); } }];
}

/** The residual beneficiary takes uncredited (free) ETH once the order is not live. */
export function withdrawSurplusSteps(o: ApiOrder, recipient: Address): Step[] {
  return [{
    key: "surplus",
    label: "Withdraw ETH",
    call: async ({ pub, account }) => {
      requireActions();
      const info = await readOrder(pub, d, o.address);
      if (info.isLive) throw new Stop("The order is still live.");
      if (!sameAddress(info.residual, account)) throw new Stop("Only the order's owner when it ended can withdraw.");
      if (info.freeBalance === 0n) throw new Stop("No free ETH to withdraw.");
      return tx.withdrawSurplus(o.address, recipient, info.freeBalance);
    },
  }];
}

/** Replenish a live bid with plain ETH. Open orders only — ETH sent to a closed order is stranded
 * as the residual's surplus (D16). */
export function topUpSteps(o: ApiOrder, value: bigint): Step[] {
  return [{
    key: "topup",
    label: "Add ETH",
    call: async ({ pub }) => {
      requireActions();
      const info = await readOrder(pub, d, o.address, { kind: "bid" });
      if (!info.isLive) throw new Stop("This offer is closed.");
      return tx.topUp(o.address, value);
    },
  }];
}

/** Transfer an Actions token directly (only while its underlying order is live). */
export function transferActionSteps(from: Address, to: Address, tokenId: bigint): Step[] {
  return [{ key: "transfer", label: "Transfer the Actions token", call: async () => { requireActions(); return tx.transferAction(d, from, to, tokenId); } }];
}

/** Remove an approve-all a seller granted ExchangeAction for incoming bids on `nft`. */
export function revokeAllSteps(nft: Address, name: string): Step[] {
  return [{ key: "revoke", label: `Remove approval for all ${name}`, call: async () => { requireActions(); return tx.revokeAllForBids(d, nft); } }];
}

/**
 * Create a ReservedAction order: approve the ReservedAction for the target token, then create.
 * Creation deploys and activates the order in one transaction, and activation asks the target to
 * reserve the operation for the order's own (freshly deployed, unpredictable) address — so there is
 * no front-run surface. `target` is the ERC721 that must approve ReservedAction (e.g. Artwork).
 */
export function reservedIssuanceSteps(spec: OrderSpec, target: { nft: Address; tokenId: bigint }): Step[] {
  const reservedApproved = async (pub: PublicClient, account: Address) =>
    sameAddress(await getApproved(pub, target.nft, target.tokenId), d.reservedAction!) ||
    (await isApprovedForAll(pub, target.nft, account, d.reservedAction!));
  return [
    {
      key: "approve",
      label: "Allow reserved actions on the NFT",
      group: 0,
      done: ({ pub, account }) => reservedApproved(pub, account),
      call: async ({ pub, account }) => {
        requireActions();
        if (!sameAddress(await ownerOf(pub, target.nft, target.tokenId), account)) throw new Stop("You no longer hold the NFT.");
        return tx.approveToken(target.nft, d.reservedAction!, target.tokenId);
      },
    },
    {
      key: "create",
      label: "Create the reserved action",
      group: 0,
      call: async ({ pub, account, batch }) => {
        requireActions();
        if (!batch && !(await reservedApproved(pub, account))) throw new Stop("Allow reserved actions on the NFT first.");
        return tx.create(d, spec);
      },
    },
  ];
}

// ------------------------------------------------------------------------------------------------
// Reserved action: the local Artwork example (palette/renderer change reserved for an order).

export const ArtworkKind = { Palette: 0, Renderer: 1 } as const;

export const artworkColor = (pub: PublicClient, artwork: Address, tokenId: bigint) =>
  pub.readContract({ address: artwork, abi: artworkAbi, functionName: "colorOf", args: [tokenId] });
export const artworkRenderer = (pub: PublicClient, artwork: Address, tokenId: bigint) =>
  pub.readContract({ address: artwork, abi: artworkAbi, functionName: "rendererOf", args: [tokenId] });

export type ArtworkReserveArgs = {
  artwork: Address; tokenId: bigint; kind: number; allowed: bigint;
  price: bigint; targetValue: bigint; ownerOnly?: boolean; deadline: bigint;
};

/**
 * Plan a reserved Artwork change: approve the ReservedAction for the Artwork token, then create the
 * order (which deploys, activates and has Artwork reserve the operation for it, all in one call).
 * The reservation's forwarded value is `targetValue`; the executor later pays `price` and the
 * surplus (`price - targetValue`) is credited to the payee (the issuer when `ownerOnly`, else the
 * owner). The new order's address is read back from the receipt (`createdOrder`).
 */
export function artworkIssuanceSteps(a: ArtworkReserveArgs): Step[] {
  const operation = artworkOperation(a.tokenId, a.kind, a.allowed);
  const spec = tx.reservedSpec(d, {
    target: a.artwork, operation, price: a.price, targetValue: a.targetValue,
    ownerOnly: a.ownerOnly ?? false, deadline: a.deadline,
  });
  return reservedIssuanceSteps(spec, { nft: a.artwork, tokenId: a.tokenId });
}

/** Execute a reserved Artwork change with a chosen option (must be in the allowed bitmask), paying
 * exactly the reserved `price`. */
export function executeArtworkSteps(order: ApiOrder, choice: number, price: bigint): Step[] {
  return executeReservedSteps(order, artworkChoiceInput(choice), price);
}

/** Options allowed by a bitmask, as choice indices (0..255). */
export const allowedChoices = (allowed: bigint): number[] => {
  const out: number[] = [];
  for (let i = 0; i < 256; i++) if ((allowed >> BigInt(i)) & 1n) out.push(i);
  return out;
};

/** On-chain split preview at each price for the create-listing breakdown: the fee rate a new order
 * would snapshot (never hardcoded) and the collection's uncapped ERC2981 royalty, run through the
 * same capping `split` the contract uses. */
export async function previewSplits(pub: PublicClient, nft: Address, tokenId: bigint, prices: bigint[]) {
  const feeBps = await newOrderFeeBps(pub, d);
  return Promise.all(prices.map(async (price) => {
    const [, royaltyAsked] = await royaltyOf(pub, d, nft, tokenId, price);
    return { ...split(price, feeBps, royaltyAsked), royaltyAsked };
  }));
}

export { d as DEPLOYMENT };
export type { Deployment };
