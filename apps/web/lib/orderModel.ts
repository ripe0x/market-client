import type { Address } from "viem";
import type { ActionKind, ApiOrder } from "@market/protocol";
import { isClosed, isExpired } from "./orderDisplay";
import { sale } from "./actions/sale";
import { bid } from "./actions/bid";
import { reserved } from "./actions/reserved";
import { unknown } from "./actions/unknown";

/*
 * What an order is to the viewer, what state it is in, and which action leads (design pass §3.4,
 * §3.5, §3.9). Pages render from this; they never decide on their own what is primary.
 */

/** The viewer's relation to an order. `holder` holds an NFT the order would take (an offer). */
export type Relation = "owner" | "issuer" | "holder" | "other";

/**
 * open: live and usable now. held: a listing whose owner holds the NFT inside, not for sale.
 * stopped: live but blocked (royalty above the limit, offer short of ETH). ended_with_asset: over,
 * with an NFT or ETH still inside. sold, used, ended: over and empty.
 */
export type State =
  | "open" | "held" | "not_started" | "stopped" | "ended_with_asset" | "sold" | "used" | "ended" | "invalid";

/** The closed set of tag weights: the fill tells how much it concerns you. */
export type Weight = "waiting" | "yours" | "open" | "closed";
export type Tag = { weight: Weight; text: string };

/** Outcomes, rendered as labels by lib/words.ts. */
export type Verb =
  | "buy" | "buyActionsToken" | "makeOffer" | "claim" | "withdraw" | "list" | "listActionsToken"
  | "changePrice" | "unlist" | "accept" | "addEth" | "cancelOffer" | "use" | "cancel" | "release";

/** Candidates by rung: `waiting` is rung 1, `main` rung 2, `quiet` never leads. */
export type Candidates = { tag: Tag; waiting?: Verb; main?: Verb; quiet?: Verb[] };

export type ActionSpec = {
  kind: ActionKind;
  noun: string;
  holds: string;
  figure: string | null;
  /** Term keys, in display order. */
  terms: readonly string[];
  timeline: readonly string[];
  candidates: (relation: Relation, state: State, order: Pick<ApiOrder, "ownerExecutes">) => Candidates;
};

/** A function, not a const: the spec modules import this one, so nothing here may read them at load. */
export const specFor = (kind: ActionKind): ActionSpec => ({ sale, bid, reserved, unknown })[kind] ?? unknown;

const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** Owner wins over issuer; `holdsMatch` is whether the viewer holds an NFT this order would take. */
export function relationOf(
  order: Pick<ApiOrder, "owner" | "issuer">,
  viewer: Address | undefined,
  holdsMatch = false,
): Relation {
  if (same(order.owner, viewer)) return "owner";
  if (holdsMatch) return "holder";
  if (same(order.issuer, viewer)) return "issuer";
  return "other";
}

/** State at `now` (chain time): the indexer's status may predate an expiry. */
export function stateOf(
  o: Pick<ApiOrder, "status" | "deadline" | "closedAt" | "withdrawable" | "escrowed" | "balance">,
  now: bigint,
): State {
  if (o.status === "invalid") return "invalid";
  const live = !isClosed(o) && !isExpired(o, now);
  if (live) {
    if (o.status === "live") return "open";
    if (o.status === "not_for_sale") return "held";
    if (o.status === "not_started") return "not_started";
    if (o.status === "blocked" || o.status === "underfunded") return "stopped";
  }
  if (o.withdrawable || (!isClosed(o) && (o.escrowed || BigInt(o.balance) > 0n))) return "ended_with_asset";
  if (o.status === "sold" || o.status === "sold_out") return "sold";
  if (o.status === "executed") return "used";
  return "ended";
}

const LIVE: State[] = ["open", "held", "not_started", "stopped"];

export type Actions = { tag: Tag; primary?: Verb; secondary?: Verb; more: Verb[] };

/**
 * The ladder: something waiting for you leads; else the main move for your relation; else nothing
 * leads and the first remaining verb is the secondary. Cancel only appears among the quiet verbs.
 */
export function actionsFor(
  spec: ActionSpec,
  relation: Relation,
  state: State,
  order: Pick<ApiOrder, "ownerExecutes"> = { ownerExecutes: false },
): Actions {
  const c = spec.candidates(relation, state, order);
  // An issuer who no longer owns a live order sees it as theirs rather than as closed.
  if (relation === "issuer" && c.tag.weight === "closed" && LIVE.includes(state)) c.tag = tag("yours", "Issued by you");
  const primary = c.waiting ?? c.main;
  const rest = [...(c.waiting && c.main ? [c.main] : []), ...(c.quiet ?? [])];
  return { tag: c.tag, primary, secondary: rest[0], more: rest.slice(1) };
}

export const tag = (weight: Weight, text: string): Tag => ({ weight, text });

/** Tags for states every kind shares once nothing can be done. */
export const endedTag = (state: State): Tag =>
  tag("closed", state === "sold" ? "Sold" : state === "used" ? "Used" : state === "not_started" ? "Starts" : "Ended");
