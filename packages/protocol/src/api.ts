// Response types of the indexer's REST API (apps/indexer/src/api) for owned orders (D514): every
// order is owned through its Actions token, and a sale sells its order's Actions token (D516). bigint values travel as decimal strings; addresses are checksummed hex; times are unix
// seconds as numbers. The client always re-checks eligibility against the chain before a write;
// these shapes are for listing and display only.
import type { Address, Hex } from "viem";
import type { Schedule } from "./schedule";
import type { ActionKind } from "./orders";

export type Wei = string;

/**
 * Status at the `at` time of the request. Orders are created live in one transaction. Sales: live
 * (for sale at its asking price), not_for_sale (live, no asking price applies: bought and not yet
 * claimed, or taken off sale), not_started, expired, blocked, sold (bought and claimed together),
 * claimed (its owner claimed the NFT), cancelled, invalid. Bids: live, not_started, expired,
 * underfunded, blocked, sold_out, cancelled, invalid. Reserved: live, expired, executed, cancelled,
 * invalid.
 */
export type OrderStatus =
  | "live" | "not_for_sale" | "not_started" | "expired" | "blocked" | "underfunded"
  | "sold" | "claimed" | "executed" | "sold_out" | "cancelled" | "invalid";

/** The asking price that applies to a sale order's Actions token (D516). `active` is false when
 * its setter no longer owns the order's Actions token, it expired, or the order is not live. */
export type ApiAsk = { schedule: ApiSchedule; seller: Address; expiry: number; maxRoyaltyBps: number; active: boolean };

export type ApiSchedule = { startPrice: Wei; endPrice: Wei; startTime: number; endTime: number };

export type ApiOrder = {
  address: Address;
  kind: ActionKind;
  issuer: Address;
  action: Address;
  actionCodehash: Hex;
  /** Owner (Actions token holder) while live; the owner when it ended afterwards (its residual). */
  owner: Address;
  /** Only the owner may execute (reserved with ownerOnly). A sale's claim is always owner-only. */
  ownerExecutes: boolean;
  /** Raw `Created.spec.config`; needed for every execution and recovery. */
  config: Hex;
  /** Order deadline (exclusive, unix seconds); 0 means perpetual. */
  deadline: string;
  state: number;
  status: OrderStatus;
  // ExchangeAction fields (absent for unrecognized actions).
  nft?: Address;
  collectionName?: string | null;
  tokenId?: string;
  anyToken?: boolean;
  isActionsCollection?: boolean;
  /** Bids: the order's schedule. Sales: the config's schedule (the initial asking price); see `ask`. */
  schedule?: ApiSchedule;
  /** Sales: the asking price on record for the order's Actions token, active or not. */
  ask?: ApiAsk | null;
  /** Bids: 0 and 1 both mean one. */
  maxExecutions?: string;
  executions?: number;
  maxRoyaltyBps?: number;
  maxFeeBps?: number;
  /** Fee rate the order snapshotted at activation, basis points. */
  feeBps?: number;
  /** Who receives the payment: the owner for sales and reserved anyone-orders, the issuer for
   * owner-only reserved orders. Bids pay the seller the executor names. */
  payee?: Address;
  createdAt: number;
  createdTx: Hex;
  /** Free (uncredited) balance. */
  balance: Wei;
  totalCredits: Wei;
  escrowed: boolean;
  quoteError: string | null;
  /** Price at the request's `at` (sales: from the active asking price). */
  priceNow?: Wei;
  /** Terminal and holding recoverable ETH or an NFT whose transfer is still permitted. */
  withdrawable: boolean;
  closedAt: number | null;
};

export type ApiFill = {
  id: string;
  order: Address;
  kind: ActionKind;
  nft: Address;
  collectionName: string | null;
  tokenId: string;
  price: Wei;
  royalty: Wei;
  fee: Wei;
  proceeds: Wei;
  buyer: Address;
  seller: Address;
  /** Sales: "nft" when the buyer claimed in the same execution, "actions_token" when the buyer
   * took only the order's Actions token. Bids: "nft". */
  delivered: "nft" | "actions_token";
  timestamp: number;
  tx: Hex;
};

export type ApiCollection = {
  address: Address;
  name: string | null;
  symbol: string | null;
  isERC721: boolean;
  supports2981: boolean;
  floor: Wei | null;
  topOffer: Wei | null;
  listed: number;
  offers: number;
  volume: Wei;
  sales: number;
};

export type Page<T> = { items: T[]; next: string | null; total: number };
export type ApiStatus = { deploymentId?: string; releaseId?: string; chainId: number; block: string; timestamp: number; ready: boolean };
/** Everything an account has a stake in. listings: sale orders it owns or issued (for sale or not,
 * including bought and unclaimed); offers: its bids; reserved/other: its reserved and unknown-kind
 * orders under the same row filter; credits: ETH owed to the account by any order (a reserved
 * action credits its issuer on each use), each joined to its order's kind. */
export type ApiPositions = {
  listings: ApiOrder[];
  offers: ApiOrder[];
  reserved: ApiOrder[];
  other: ApiOrder[];
  credits: { order: Address; kind: ActionKind; amount: Wei }[];
};
export type ApiSearch = {
  collections: Pick<ApiCollection, "address" | "name" | "symbol">[];
  tokens: { nft: Address; collectionName: string | null; tokenId: string }[];
};

/** Credit balances and history for a backing account, served even after its token burns. */
export type ApiCredit = { beneficiary: Address; amount: Wei };
export type ApiAccountEvent = { id: string; kind: string; timestamp: number; block: string; tx: Hex; actor?: Address; from?: Address; to?: Address; recipient?: Address; beneficiary?: Address; amount?: string };
export type ApiAccount = ApiOrder & { credits: ApiCredit[]; history: ApiAccountEvent[] };

export const toSchedule = (s: ApiSchedule): Schedule => ({
  startPrice: BigInt(s.startPrice),
  endPrice: BigInt(s.endPrice),
  startTime: BigInt(s.startTime),
  endTime: BigInt(s.endTime),
});
