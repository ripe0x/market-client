import { Hono } from "hono";
import { cors } from "hono/cors";
import { and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, lte, max, min, or, sql } from "ponder";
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
  const rows = await db.select({ collection: action.collection, count: count() }).from(action)
    .where(isNotNull(action.collection)).groupBy(action.collection)
    .orderBy(desc(max(action.created)), asc(action.collection)).limit(limit + 1).offset(offset);
  return c.json({
    chainId: release.chainId, market: release.market.toLowerCase(),
    items: rows.slice(0, limit), next: rows.length > limit ? offset + limit : null,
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

app.get("/v1", async c => {
  const q = c.req.query();
  const account = q.account;
  const collection = q.collection;
  const params = pagination(q);
  if ((account !== undefined && (!isAddress(account) || account === zeroAddress)) ||
      (collection !== undefined && !isAddress(collection)) ||
      (q.id !== undefined && (!/^\d{1,49}$/.test(q.id) || BigInt(q.id) >= 1n << 160n)) ||
      (q.tokenId !== undefined && (!collection || !/^\d{1,78}$/.test(q.tokenId) || BigInt(q.tokenId) >= 1n << 256n)) ||
      [q.listed, q.offered, q.live].some(value => value !== undefined && !/^[01]$/.test(value)) ||
      (q.type !== undefined && !["nft","other"].includes(q.type)) ||
      (q.sort !== undefined && !["lowest", "highest", "newest"].includes(q.sort)) || !params) {
    return c.json({ error: "Invalid V1 filter or pagination" }, 400);
  }
  const { limit, offset } = params;

  const [snapshot] = await db.select().from(head).where(eq(head.id, 1));
  if (!snapshot) return c.json({ error: "Waiting for V1 indexer head" }, 503);
  const { block, timestamp } = snapshot;
  const owned = account ? db.select({ id: holding.id }).from(holding)
    .where(and(eq(holding.account, account), gt(holding.balance, 0n))) : null;
  const resource = and(
    q.id ? eq(action.id, BigInt(q.id)) : undefined,
    collection ? eq(action.collection, collection) : undefined,
    q.tokenId ? eq(action.tokenId, BigInt(q.tokenId)) : undefined,
  );
  const resourceIds = resource ? db.select({ id: action.id }).from(action).where(resource) : null;
  const active = and(gt(action.totalSupply, 0n), or(eq(action.deadline, 0n), gt(action.deadline, timestamp)));
  const listed = q.listed === "1";
  const offered = q.offered === "1";
  const liveOnly = listed || offered || q.live === "1";
  const filter = and(
    resource,
    q.type === "nft" ? isNotNull(action.collection) : q.type === "other" ? isNull(action.collection) : undefined,
    liveOnly ? active : undefined,
    listed ? inArray(action.id, db.select({ id: book.id }).from(book).where(eq(book.bid, false))) : undefined,
    offered ? inArray(action.id, db.select({ id: book.id }).from(book).where(eq(book.bid, true))) : undefined,
    account && owned ? or(inArray(action.id, owned),
      inArray(action.id, db.select({ id: book.id }).from(book).where(eq(book.maker, account)))) : undefined,
  );

  const byPrice = listed && (q.sort === "highest" || q.sort === "lowest");
  const best = db.select({ source: book.id, price: min(book.price).as("best") }).from(book)
    .where(eq(book.bid, false)).groupBy(book.id).as("lowest");
  const actions = byPrice
    ? db.select({ row: action }).from(action).innerJoin(best, eq(best.source, action.id)).where(filter)
      .orderBy(q.sort === "highest" ? desc(best.price) : asc(best.price), desc(action.created))
    : db.select({ row: action }).from(action).where(filter).orderBy(desc(action.created));

  // An account's receipts include original claims after transfer and collectibles acquired later.
  const [rows, records, events, credits] = await Promise.all([
    actions.limit(limit + 1).offset(offset),
    db.select().from(receipt).where(and(
      resourceIds ? inArray(receipt.actionId, resourceIds) : undefined,
      account && owned ? or(eq(receipt.holder, account), inArray(receipt.id, owned)) : undefined,
    )).orderBy(desc(receipt.id)).limit(limit + 1).offset(offset),
    db.select().from(activity).where(and(
      resourceIds ? inArray(activity.id, resourceIds) : undefined,
      account ? or(eq(activity.from, account), eq(activity.to, account)) : undefined,
    )).orderBy(desc(activity.position)).limit(limit + 1).offset(offset),
    account ? db.select().from(credit).where(eq(credit.account, account)) : [],
  ]);
  const page = rows.slice(0, limit).map(r => r.row);
  const ids = page.map(r => r.id);
  const allIds = [...ids, ...records.map(r => r.id)];
  const [quotes, balances] = await Promise.all([
    orders(ids, account),
    account && allIds.length ? db.select().from(holding)
      .where(and(eq(holding.account, account), inArray(holding.id, allIds))) : [],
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
  const receipts = records.slice(0, limit).map(r => ({ ...r, balance: balance.get(r.id) ?? 0n }));
  const more = rows.length > limit || (!liveOnly && (records.length > limit || events.length > limit));
  const body = {
    chainId: release.chainId, market: release.market.toLowerCase(), block, timestamp,
    credit: credits[0]?.amount ?? 0n, items, receipts, activity: events.slice(0, limit),
    next: more ? offset + limit : null,
  };
  return c.body(JSON.stringify(body, (_key, value) => typeof value === "bigint" ? value.toString() : value),
    200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
});

export default app;
