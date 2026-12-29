import { index, onchainTable, primaryKey } from "ponder";

export const action = onchainTable("action", (t) => ({
  id: t.bigint().primaryKey(),
  address: t.hex().notNull(),
  issuer: t.hex().notNull(),
  name: t.text(),
  description: t.text(),
  target: t.hex().notNull(),
  selector: t.hex().notNull(),
  collection: t.hex(),
  tokenId: t.bigint(),
  supply: t.bigint().notNull(),
  totalSupply: t.bigint().notNull(),
  maxUnits: t.bigint().notNull(),
  consumable: t.boolean().notNull(),
  deadline: t.bigint().notNull(),
  valuePerUnit: t.bigint().notNull(),
  policy: t.hex().notNull(),
  created: t.bigint().notNull(),
}), t => ({ collection: index().on(t.collection, t.tokenId), created: index().on(t.created) }));

// ERC1155 transfers can precede Created. Receipts share this ledger, never the order book.
export const holding = onchainTable("holding", (t) => ({
  account: t.hex().notNull(),
  id: t.bigint().notNull(),
  balance: t.bigint().notNull(),
}), t => ({ pk: primaryKey({ columns: [t.account, t.id] }) }));

export const book = onchainTable("book", (t) => ({
  id: t.bigint().notNull(),
  maker: t.hex().notNull(),
  bid: t.boolean().notNull(),
  quantity: t.bigint().notNull(),
  price: t.bigint().notNull(),
  minNetPerUnit: t.bigint().notNull(),
  orderId: t.bigint().notNull(),
}), t => ({ pk: primaryKey({ columns: [t.id, t.bid, t.maker] }), maker: index().on(t.maker) }));

export const receipt = onchainTable("receipt", (t) => ({
  id: t.bigint().primaryKey(),
  actionId: t.bigint().notNull(),
  holder: t.hex().notNull(),
  beneficiary: t.hex().notNull(),
  quantity: t.bigint().notNull(),
  resultHash: t.hex().notNull(),
  claimed: t.boolean().notNull(),
}), t => ({ holder: index().on(t.holder), actionId: index().on(t.actionId) }));

export const credit = onchainTable("credit", t => ({
  account: t.hex().primaryKey(),
  amount: t.bigint().notNull(),
}));

export const activity = onchainTable("activity", t => ({
  position: t.bigint().primaryKey(),
  id: t.bigint().notNull(),
  kind: t.text().notNull(),
  from: t.hex().notNull(),
  to: t.hex().notNull(),
  quantity: t.bigint().notNull(),
  amount: t.bigint().notNull(),
  net: t.bigint(),
  tx: t.hex().notNull(),
  timestamp: t.bigint().notNull(),
}), t => ({ tx: index().on(t.tx), id: index().on(t.id), sender: index().on(t.from), recipient: index().on(t.to) }));

export const head = onchainTable("head", t => ({
  id: t.integer().primaryKey(),
  block: t.bigint().notNull(),
  timestamp: t.bigint().notNull(),
}));
