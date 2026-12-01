// Fixed-price purchases in the owned-order model are ordinary orders (kind "covered"): the backing
// account == the order address, and issuance is the shared listing flow (approve the collection
// once, then `create` moves the NFT into the order and activates it: D513). All the lifecycle
// actions (exercise, cancel, finalize, recover, credits) live in data/flows.ts and are wired from
// PurchasesView. Proceeds and the collateral claim stay with the issuer; the order is owned through
// its Actions token, which the issuer usually sells.
import { tx, type OrderSpec } from "@market/protocol";
import type { Address } from "viem";
import { DEPLOYMENT as d } from "@/lib/deployment";
import { listingSteps } from "@/data/flows";
import type { Step } from "./txflow";

export type PurchaseDraft = { nft: Address; tokenId: string; price: string; deadline: string; maxRoyaltyBps: number };

export const purchaseDraftKey = (wallet: Address) => `market:purchase:${d.deploymentId}:${wallet.toLowerCase()}`;

/** The covered-purchase OrderSpec for a draft. The issuer (the connected wallet) keeps the proceeds
 * and the collateral claim; the spec names no recipient (D514). */
export const coveredSpecOf = (draft: PurchaseDraft): OrderSpec =>
  tx.coveredSpec(d, {
    nft: draft.nft,
    tokenId: BigInt(draft.tokenId),
    price: BigInt(draft.price),
    maxRoyaltyBps: draft.maxRoyaltyBps,
    deadline: BigInt(draft.deadline),
  });

/** Approve the collection if needed (the step is skipped when already approved), then create the
 * purchase in one call (`create` moves the NFT in and activates). The issuer is the connected wallet. */
export const issuanceSteps = (draft: PurchaseDraft): Step[] =>
  listingSteps(draft.nft, "covered", [{ spec: coveredSpecOf(draft), tokenId: BigInt(draft.tokenId) }], false, (id) => `#${id}`);
