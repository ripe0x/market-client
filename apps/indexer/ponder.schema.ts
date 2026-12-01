import { index, onchainTable, primaryKey } from "ponder";

/** One row per order Market created. Time-based and deadline-effective states are computed at
 * query time, never stored. All addresses here are unauthenticated hints: a client must verify an
 * order via readOrder (Market.isOrder + actionCodehash vs deployed code) before trusting it. */
export const order = onchainTable(
  "order",
  (t) => ({
    address: t.hex().primaryKey(),
    kind: t.text().notNull(), // sale | bid | reserved | unknown
    issuer: t.hex().notNull(),
    action: t.hex().notNull(),
    actionCodehash: t.hex().notNull(),
    config: t.hex().notNull(),
    deadline: t.bigint().notNull(), // exclusive; 0 never expires
    state: t.integer().notNull(), // 0 None 1 Live 2 Completed 3 Canceled 4 Expired
    /** Current Actions-token owner while live; the ending owner (its residual) after burn. Null
     * only in the instant between Created and the activation mint. Tracked from Actions.Transfer. */
    owner: t.hex(),
    /** Only the owner may execute: reserved with ownerOnly (a sale's claim is always owner-only). */
    ownerExecutes: t.boolean().notNull(),
    /** Decodes to a known action with usable terms. Invalid rows show only to their issuer. */
    valid: t.boolean().notNull(),
    // Decoded ExchangeAction terms (zero/empty for other actions).
    nft: t.hex().notNull(),
    tokenId: t.bigint().notNull(),
    anyToken: t.boolean().notNull(),
    isActionsCollection: t.boolean().notNull(),
    /** Config schedule. Sales: the initial asking price (immutable); ApiOrder.schedule. Bids: the
     * order's pricing schedule. */
    startPrice: t.bigint().notNull(),
    endPrice: t.bigint().notNull(),
    startTime: t.bigint().notNull(),
    endTime: t.bigint().notNull(),
    maxExecutions: t.bigint().notNull(),
    /** Current asking price's royalty limit (config's until setAsk changes it). */
    maxRoyaltyBps: t.integer().notNull(),
    maxFeeBps: t.integer().notNull(),
    // D516 asking price for a sale order's Actions token (zero/empty for other kinds). askSeller
    // zero means off sale; the initial ask (config schedule, bound to the activation owner, no
    // expiry) applies from activation until setAsk/cancelAsk replaces it.
    askSeller: t.hex(),
    askStartPrice: t.bigint().notNull(),
    askEndPrice: t.bigint().notNull(),
    askStartTime: t.bigint().notNull(),
    askEndTime: t.bigint().notNull(),
    askExpiry: t.bigint().notNull(), // exclusive; 0 means the order's deadline
    /** How a completed sale ended: 'sold' (buy-and-claim) or 'claimed' (owner claim). */
    closedBy: t.text(),
    createdAt: t.bigint().notNull(),
    createdBlock: t.bigint().notNull(),
    createdTx: t.hex().notNull(),
    /** Fee rate snapshotted at activation (ExchangeAction activationTerms); -1 before activation. */
    feeBps: t.integer().notNull(),
    activationTerms: t.hex().notNull(),
    executions: t.integer().notNull(),
    balance: t.bigint().notNull(),
    balanceBlock: t.bigint().notNull(),
    totalCredits: t.bigint().notNull(),
    escrowed: t.boolean().notNull(),
    escrowBlock: t.bigint().notNull(),
    quoteError: t.text(),
    quoteBlock: t.bigint(),
    closedAt: t.bigint(),
    closedTx: t.hex(),
  }),
  (t) => ({
    nftKind: index().on(t.nft, t.kind),
    issuer: index().on(t.issuer),
    owner: index().on(t.owner),
    token: index().on(t.nft, t.tokenId),
  }),
);

/** One row per settlement (ExchangeAction.Exchanged) of a Market-created order. */
export const fill = onchainTable(
  "fill",
  (t) => ({
    id: t.text().primaryKey(), // `${tx}-${order}-${logIndex}`
    order: t.hex().notNull(),
    kind: t.text().notNull(),
    nft: t.hex().notNull(),
    tokenId: t.bigint().notNull(),
    price: t.bigint().notNull(),
    royalty: t.bigint().notNull(),
    fee: t.bigint().notNull(),
    proceeds: t.bigint().notNull(),
    buyer: t.hex().notNull(),
    seller: t.hex().notNull(),
    /** "nft" when the buyer received the NFT (buy-and-claim, bids); "actions_token" when only the
     * sale order's Actions token moved (a plain Buy). */
    delivered: t.text().notNull(),
    selfTrade: t.boolean().notNull(),
    timestamp: t.bigint().notNull(),
    block: t.bigint().notNull(),
    tx: t.hex().notNull(),
  }),
  (t) => ({ nftTime: index().on(t.nft, t.timestamp), buyer: index().on(t.buyer), seller: index().on(t.seller), order: index().on(t.order) }),
);

export const collection = onchainTable("collection", (t) => ({
  address: t.hex().primaryKey(),
  name: t.text(),
  symbol: t.text(),
  isERC721: t.boolean().notNull(),
  isERC1155: t.boolean().notNull(),
  supports2981: t.boolean().notNull(),
  firstSeenBlock: t.bigint().notNull(),
}));

export const token = onchainTable(
  "token",
  (t) => ({ nft: t.hex().notNull(), tokenId: t.bigint().notNull(), lastSalePrice: t.bigint(), lastSaleAt: t.bigint() }),
  (t) => ({ pk: primaryKey({ columns: [t.nft, t.tokenId] }) }),
);

/** Chain head as last seen by the poll; the API's default `at`. */
export const meta = onchainTable("meta", (t) => ({ id: t.integer().primaryKey(), block: t.bigint().notNull(), timestamp: t.bigint().notNull() }));

/** Reserved ETH owed to a beneficiary by an order account; survives token burning. */
export const credit = onchainTable(
  "credit",
  (t) => ({ account: t.hex().notNull(), beneficiary: t.hex().notNull(), amount: t.bigint().notNull() }),
  (t) => ({ pk: primaryKey({ columns: [t.account, t.beneficiary] }), beneficiary: index().on(t.beneficiary) }),
);

/** Lifecycle, settlement and payment history of an order account. */
export const accountEvent = onchainTable(
  "account_event",
  (t) => ({
    id: t.text().primaryKey(),
    account: t.hex().notNull(),
    kind: t.text().notNull(),
    timestamp: t.bigint().notNull(),
    block: t.bigint().notNull(),
    tx: t.hex().notNull(),
    actor: t.hex(),
    from: t.hex(),
    to: t.hex(),
    beneficiary: t.hex(),
    recipient: t.hex(),
    amount: t.bigint(),
  }),
  (t) => ({ account: index().on(t.account) }),
);
