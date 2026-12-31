import { Hono } from "hono";
import { cors } from "hono/cors";
import { and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, lte, max, min, ne, or, sql } from "ponder";
import { db } from "ponder:api";
import { action, activity, book, credit, head, holding, receipt } from "ponder:schema";
import { isAddress, zeroAddress, type Address } from "viem";
import { release } from "../../config";

const app = new Hono();
app.use("*", cors({ origin: process.env.WEB_ORIGIN?.split(",") ?? "*", allowMethods: ["GET"] }));

function pagination(q: Record<string, string>) {
  const limit = Number(q.limit ?? "40");
  const offset = Number(q.offset ?? "0");
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 ||
      !Number.isSafeInteger(offset) || offset < 0 || offset > 2_147_483_647) return;
  return { limit, offset };
}

app.get("/v1/collections", async c => {
  const page = pagination(c.req.query());
  if (!page) return c.json({ error: "Invalid pagination" }, 400);
  const { limit, offset } = page;
  const [snapshot] = await db.select().from(head).where(eq(head.id, 1));
  if (!snapshot) return c.json({ error: "Waiting for V1 indexer head" }, 503);
  const asks = db.select({ id: book.id }).from(book).where(eq(book.bid, false));
  const rows = await db.select({
    collection: action.collection, count: count(),
    listed: sql<number>`count(*) filter (where ${activeAt(snapshot.timestamp)} and ${inArray(action.id, asks)})`.mapWith(Number),
  }).from(action)
    .where(isNotNull(action.collection)).groupBy(action.collection)
    .orderBy(desc(max(action.created)), asc(action.collection)).limit(limit + 1).offset(offset);
  return c.json({
    chainId: release.chainId, market: release.market.toLowerCase(),
    block: String(snapshot.block), items: rows.slice(0, limit), next: rows.length > limit ? offset + limit : null,
  }, 200, { "Cache-Control": "no-store" });
});

// Cap output for each book independently without hiding the querying account's own order.
async function orders(ids: bigint[], account?: Address) {
  if (!ids.length) return [];
  const ranked = db.select({
    id: book.id, bid: book.bid, maker: book.maker, price: book.price, quantity: book.quantity,
    orderId: book.orderId, minNetPerUnit: book.minNetPerUnit,
    rank: sql<number>`row_number() over (partition by ${book.id}, ${book.bid}
      order by case when ${book.bid} then -${book.price} else ${book.price} end, ${book.orderId})`.as("rank"),
  }).from(book).where(inArray(book.id, ids)).as("ranked");
  return db.select().from(ranked)
    .where(or(lte(ranked.rank, 20), account ? eq(ranked.maker, account) : undefined))
    .orderBy(asc(ranked.rank));
}

// Sum the whole account before pagination. Aggregate holdings and bids separately:
// a wallet can hold units and have an offer on the same Action.
async function portfolio(account: Address, timestamp: bigint) {
  const [offers, positions, payments, received] = await Promise.all([
    db.select({
      escrowWei: sql<string>`coalesce(sum(${book.price} * ${book.quantity}), 0)::text`,
      releaseWei: sql<string>`coalesce(sum(${book.price} * ${book.quantity})
        filter (where ${inactiveAt(timestamp)}), 0)::text`,
    }).from(book).innerJoin(action, eq(action.id, book.id))
      .where(and(eq(book.maker, account), eq(book.bid, true))),
    db.select({
      nfts: sql<string>`count(*) filter (where ${action.collection} is not null)::text`,
      liveActions: sql<string>`count(*) filter (where ${action.collection} is null)::text`,
    }).from(holding).innerJoin(action, eq(action.id, holding.id))
      .where(and(eq(holding.account, account), gt(holding.balance, 0n), activeAt(timestamp))),
    db.select({ to: activity.to, amount: activity.amount, tx: activity.tx, timestamp: activity.timestamp })
      .from(activity).where(and(eq(activity.from, account), eq(activity.kind, "Withdrawn"), gt(activity.amount, 0n)))
      .orderBy(desc(activity.position)).limit(1),
    db.select({ count: sql<string>`count(distinct ${book.id})::text` }).from(book)
      .innerJoin(holding, eq(book.id, holding.id)).innerJoin(action, eq(action.id, book.id))
      .where(and(eq(holding.account, account), gt(holding.balance, 0n), activeAt(timestamp),
        eq(book.bid, true), ne(book.maker, account))),
  ]);
  return { ...offers[0], ...positions[0], received: received[0]?.count, lastWithdrawal: payments[0] ?? null };
}

function activeAt(timestamp: bigint) {
  return and(gt(action.totalSupply, 0n), or(eq(action.deadline, 0n), gt(action.deadline, timestamp)));
}
function inactiveAt(timestamp: bigint) {
  return sql`not (${activeAt(timestamp)})`;
}

app.get("/v1", async c => {
  const q = c.req.query();
  const account = q.account;
  const viewer = account ?? q.viewer;
  const collection = q.collection;
  const position = q.position;
  const part = q.part;
  const search = q.name?.trim();
  const params = pagination(q);
  if ((part !== undefined && !["items","activity","receipts"].includes(part)) ||
      (search !== undefined && (!search || search.includes("\0") || search.length > 128)) ||
      (viewer !== undefined && !isAddress(viewer)) ||
      (account !== undefined && (!isAddress(account) || account === zeroAddress)) ||
      (position !== undefined && (!account || !["nfts","actions","offers","release","owned","listed","received"].includes(position))) ||
      (collection !== undefined && !isAddress(collection)) ||
      (q.id !== undefined && (!/^\d{1,49}$/.test(q.id) || BigInt(q.id) >= 1n << 160n)) ||
      (q.tokenId !== undefined && (!collection || !/^\d{1,78}$/.test(q.tokenId) || BigInt(q.tokenId) >= 1n << 256n)) ||
      [q.listed, q.offered, q.live].some(value => value !== undefined && !/^[01]$/.test(value)) ||
      (q.type !== undefined && !["nft","other"].includes(q.type)) ||
      (q.sort !== undefined && !["lowest", "highest", "newest", "recent"].includes(q.sort)) || !params) {
    return c.json({ error: "Invalid V1 filter or pagination" }, 400);
  }
  const { limit, offset } = params;

  const [snapshot] = await db.select().from(head).where(eq(head.id, 1));
  if (!snapshot) return c.json({ error: "Waiting for V1 indexer head" }, 503);
  const { block, timestamp } = snapshot;
  const owned = account ? db.select({ id: holding.id }).from(holding)
    .where(and(eq(holding.account, account), gt(holding.balance, 0n))) : null;
  const resource = and(
    search ? sql`strpos(lower(${action.name}),lower(${search})) > 0` : undefined,
    q.id ? eq(action.id, BigInt(q.id)) : undefined,
    collection ? eq(action.collection, collection) : undefined,
    q.tokenId ? eq(action.tokenId, BigInt(q.tokenId)) : undefined,
  );
  const resourceIds = resource ? db.select({ id: action.id }).from(action).where(resource) : null;
  const active = activeAt(timestamp);
  const listed = q.listed === "1";
  const offered = q.offered === "1";
  const liveOnly = listed || offered || q.live === "1";
  const filter = and(
    resource,
    q.type === "nft" ? isNotNull(action.collection) : q.type === "other" ? isNull(action.collection) : undefined,
    liveOnly ? active : undefined,
    listed ? inArray(action.id, db.select({ id: book.id }).from(book).where(eq(book.bid, false))) : undefined,
    offered ? inArray(action.id, db.select({ id: book.id }).from(book).where(eq(book.bid, true))) : undefined,
    account && owned && position === "owned" ? inArray(action.id, owned)
      : account && position === "listed" ? and(active, inArray(action.id,
          db.select({ id: book.id }).from(book).where(and(eq(book.maker, account), eq(book.bid, false)))))
      : account && owned && position === "received" ? and(active, inArray(action.id, owned), inArray(action.id,
          db.select({ id: book.id }).from(book).where(and(ne(book.maker, account), eq(book.bid, true)))))
      : account && owned && (position === "nfts" || position === "actions")
      ? and(inArray(action.id, owned), active, position === "nfts" ? isNotNull(action.collection) : isNull(action.collection))
      : account && (position === "offers" || position === "release")
      ? and(inArray(action.id, db.select({ id: book.id }).from(book).where(and(eq(book.maker, account), eq(book.bid, true)))),
          position === "release" ? inactiveAt(timestamp) : undefined)
      : account && owned ? or(inArray(action.id, owned),
      inArray(action.id, db.select({ id: book.id }).from(book).where(eq(book.maker, account)))) : undefined,
  );

  const byPrice = listed && (q.sort === "highest" || q.sort === "lowest");
  const best = db.select({ source: book.id, price: min(book.price).as("best") }).from(book)
    .where(eq(book.bid, false)).groupBy(book.id).as("lowest");
  const total = sql`${best.price} + ${action.valuePerUnit}`;
  // Order IDs increase for every new order, including relistings of existing units.
  const recent = db.select({ source: book.id, latest: max(book.orderId).as("latest") })
    .from(book).where(eq(book.bid, false)).groupBy(book.id).as("recent");
  const actions = listed && q.sort === "recent"
    ? db.select({ row: action }).from(action).innerJoin(recent, eq(recent.source, action.id))
      .where(filter).orderBy(desc(recent.latest), desc(action.created))
    : byPrice
    ? db.select({ row: action }).from(action).innerJoin(best, eq(best.source, action.id)).where(filter)
      .orderBy(q.sort === "highest" ? desc(total) : asc(total), desc(action.created))
    : db.select({ row: action }).from(action).where(filter).orderBy(desc(action.created));

  // An account's receipts include original claims after transfer and collectibles acquired later.
  const [rows, records, events, credits, summary] = await Promise.all([
    !part || part === "items" ? actions.limit(limit + 1).offset(offset) : [],
    !part || part === "receipts" ? db.select({ row: receipt, name: action.name, collection: action.collection, tokenId: action.tokenId })
      .from(receipt).innerJoin(action, eq(action.id, receipt.actionId)).where(and(
      resourceIds ? inArray(receipt.actionId, resourceIds) : undefined,
      account && owned ? or(eq(receipt.holder, account), inArray(receipt.id, owned)) : undefined,
    )).orderBy(desc(receipt.id)).limit(limit + 1).offset(offset) : [],
    !part || part === "activity" ? db.select({ tx: activity.tx }).from(activity).where(and(
      resourceIds ? inArray(activity.id, resourceIds) : undefined,
      account ? or(eq(activity.from, account), eq(activity.to, account)) : undefined,
    )).groupBy(activity.tx).orderBy(desc(max(activity.position))).limit(limit + 1).offset(offset) : [],
    account ? db.select().from(credit).where(eq(credit.account, account)) : [],
    account && (!part || part === "items") && offset === 0 ? portfolio(account, timestamp) : undefined,
  ]);
  const page = rows.slice(0, limit).map(r => r.row);
  const ids = page.map(r => r.id);
  const allIds = [...ids, ...records.map(r => r.row.id)];
  // Fetch complete transactions so a sale cannot be separated from its credits.
  const [eventRows, quotes, balances] = await Promise.all([
    events.length ? db.select({ row: activity, name: action.name, collection: action.collection,
      tokenId: action.tokenId, issuer: action.issuer }).from(activity)
      .leftJoin(action, eq(action.id, activity.id))
      .where(inArray(activity.tx, events.slice(0, limit).map(e => e.tx)))
      .orderBy(desc(activity.position)) : [],
    orders(ids, account),
    viewer && allIds.length ? db.select().from(holding)
      .where(and(eq(holding.account, viewer), inArray(holding.id, allIds))) : [],
  ]);
  const balance = new Map(balances.map(r => [r.id, r.balance]));
  const items = page.map(row => {
    const makers = (side: boolean) => quotes.filter(order => order.id === row.id && order.bid === side)
      .map(({ maker, price, quantity, orderId, minNetPerUnit }) => ({ maker, price, quantity, orderId, minNetPerUnit }));
    return {
      ...row, live: row.totalSupply > 0n && (!row.deadline || row.deadline > timestamp),
      balance: balance.get(row.id) ?? 0n, asks: makers(false), bids: makers(true),
    };
  });
  const receipts = records.slice(0, limit).map(({ row, name, collection, tokenId }) => ({
    ...row, name, collection, tokenId, balance: balance.get(row.id) ?? 0n,
  }));
  const more = rows.length > limit || (!liveOnly && (records.length > limit || events.length > limit));
  const body = {
    chainId: release.chainId, market: release.market.toLowerCase(), block, timestamp,
    credit: credits[0]?.amount ?? 0n, portfolio: summary, items, receipts, activityComplete: true,
    activity: eventRows.map(({ row, ...meta }) => ({ ...row, ...meta })),
    next: more ? offset + limit : null,
  };
  return c.body(JSON.stringify(body, (_key, value) => typeof value === "bigint" ? value.toString() : value),
    200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
});

export default app;
