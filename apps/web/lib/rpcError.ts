import { BaseError, isHex, slice, toFunctionSelector, type Hex } from "viem";

import { native } from "@market/protocol";

export const throttled = native.throttled;

export class ConfirmationUnknown extends Error {
  constructor(hash: string) {
    super("Transaction submitted. We couldn’t confirm it yet. Check your wallet before sending again. " + hash);
  }
}

// The wallet accepted a request but never said whether it was sent. Never describe this as a failure
// that is safe to retry.
export class SubmissionUnknown extends Error {
  constructor() {
    super("Your wallet didn’t confirm whether this was sent. Check it before trying again.");
  }
}

// Contract errors a wallet or simulation can surface. Several contracts share a name, so each
// message must hold for every one of them.
const reverts: Record<string, string> = {
  "StaleOrder()": "This listing or offer changed. Review it again.",
  "MissingOrder()": "This listing or offer changed. Review it again.",
  "LimitExceeded()": "The price, proceeds or time limit changed. Review it again.",
  "WrongValue()": "The cost changed. Review it again.",
  "InvalidQuantity()": "That quantity isn’t available.",
  "ExistingBid()": "You already have an offer here. Edit it instead.",
  "Unavailable()": "This isn’t currently available.",
  "UnknownAction()": "This Action doesn’t exist on this Market.",
  "PolicyRejected()": "This Action’s conditions aren’t currently met.",
  "ExternalFailure()": "The contract this calls rejected it.",
  "Busy()": "Another transaction is using this. Try again in a moment.",
  "InvalidParty()": "Market can’t use that address. Choose another.",
  "InvalidRecipient()": "Market can’t use that address. Choose another.",
  "InvalidContext()": "Check the recipient, quantity and number.",
  "InvalidSpec()": "Market can’t create an Action with these terms.",
  "InvalidText()": "Check the name and description.",
  "InvalidPayout()": "The fee or royalty can’t be paid, so this can’t currently sell.",
  "InvalidRoyalty()": "The collection’s royalty can’t be read, so this can’t currently sell.",
  "InsufficientCredit()": "Your balance changed. Check it and try again.",
  "PaymentFailed()": "That address can’t receive ETH. Choose another.",
  "NotClaimable()": "This receipt was already claimed or belongs to another wallet.",
  "ERC1155InvalidReceiver(address)": "This wallet or recipient can’t receive Actions. Use another.",
  "ERC721InsufficientApproval(address,uint256)": "Market isn’t approved to move this NFT.",
  "ERC721IncorrectOwner(address,uint256,address)": "Your wallet no longer owns this NFT.",
};
const bySelector = new Map(Object.entries(reverts).map(([error, text]) => [toFunctionSelector(error), text]));

type Link = { name?: string; code?: unknown; data?: unknown; raw?: unknown; cause?: unknown };
function chain(error: unknown) {
  const links: Link[] = [];
  for (let e = error as Link | undefined; e && typeof e === "object" && links.length < 20; e = e.cause as Link | undefined)
    links.push(e);
  return links;
}

const rejected = (links: Link[]) => links.some(e => e.name === "UserRejectedRequestError" || e.code === 4001);
const unfunded = (links: Link[]) => links.some(e => e.name === "InsufficientFundsError");
const reverted = (links: Link[]) => links.some(e =>
  e.name === "ExecutionRevertedError" || e.name === "ContractFunctionRevertedError" || e.code === 3);

function revertData(links: Link[]): Hex | undefined {
  for (const { data, raw } of links) {
    for (const value of [raw, data, (data as { data?: unknown } | undefined)?.data])
      if (isHex(value) && value.length >= 10) return value;
  }
}

/** True when the wallet or node refused before anything could be sent. */
export function refusedBeforeSending(error: unknown) {
  const links = chain(error);
  return rejected(links) || unfunded(links) || reverted(links);
}

// Our own errors carry their message. Everything else comes from a library, wallet or node.
function own(error: unknown) {
  if (error instanceof Error && !(error instanceof BaseError) && error.name === "Error") return error.message;
  console.warn("Unmapped error", error);
}

function describe(error: unknown, fallback: string) {
  const links = chain(error);
  if (rejected(links)) return "Canceled in your wallet.";
  if (unfunded(links)) return "Not enough ETH for this and gas.";
  const data = revertData(links);
  const known = data && bySelector.get(slice(data, 0, 4));
  if (known) return known;
  if (reverted(links)) return "This would currently fail, so it wasn’t sent.";
  return own(error) ?? fallback + " Try again.";
}

const busy = "The network is busy. Try again in a moment.";

/** For anything that can end in a wallet request. */
export function rpcMessage(error: unknown, fallback: string) {
  // Anything that fails after the wallet opens arrives as SubmissionUnknown or ConfirmationUnknown.
  return throttled(error) ? busy : describe(error, fallback);
}

/** For page reads, where nothing was sent. */
export function readMessage(error: unknown, fallback: string) {
  return throttled(error) ? busy : own(error) ?? fallback;
}
