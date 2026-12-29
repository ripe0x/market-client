import { native } from "@market/protocol";
import { ponder, type Context } from "ponder:registry";
import { action, activity, book, credit, head, holding, receipt } from "ponder:schema";
import { createPublicClient, http, isAddressEqual, keccak256, zeroAddress, type Address, type Hex } from "viem";
import { payments, release, rpc } from "../config";

ponder.on("Market:setup", async () => {
  const client = createPublicClient({ transport: http(rpc) });
  const blockNumber = await native.nativeBlock(client, release);
  const vault = await client.readContract({
    address: release.market, abi: native.nativeMarketAbi, functionName: "payments", blockNumber,
  });
  if (!isAddressEqual(vault, payments)) throw new Error("Payments does not belong to the configured Market");
  const policy = release.nftPolicy;
  if (policy) {
    const code = await client.getCode({ address: policy.address, blockNumber });
    if (!code || keccak256(code) !== policy.runtimeHash.toLowerCase()) throw new Error("Unexpected NFT policy code");
    const market = await client.readContract({
      address: policy.address, abi: native.nativeNftPolicyAbi, functionName: "market", blockNumber,
    });
    if (!isAddressEqual(market, release.market)) throw new Error("NFT policy targets a different Market");
  }
});

type LogEvent = { transaction: { hash: Hex }; block: { number: bigint; timestamp: bigint }; log: { logIndex: number } };
const position = (event: LogEvent) => (event.block.number << 64n) + (BigInt(event.log.logIndex) << 32n);

async function log(context: Context, event: LogEvent, kind: string, id: bigint, from: Address, to: Address,
  quantity = 0n, amount = 0n, index = 0, net?: bigint) {
  await context.db.insert(activity).values({
    position: position(event) + BigInt(index), id, kind, from, to, quantity, amount, net,
    tx: event.transaction.hash, timestamp: event.block.timestamp,
  });
}

ponder.on("Market:Created", async ({ context, event }) => {
  const { id, issuer, owner } = event.args;
  const address = native.actionAddress(id);
  const spec = await context.client.readContract({ address, abi: native.nativeActionAbi, functionName: "spec" });
  const { target, selector, supply, maxUnits, consumable, deadline, valuePerUnit, policy } = spec;
  // Only the pinned NFT policy enforces the canonical three-word delivery template.
  // A generic call mentioning an NFT, or a recorded deposit, cannot attest current custody.
  const nft = release.nftPolicy && isAddressEqual(policy, release.nftPolicy.address);
  await context.db.insert(action).values({
    id, address, issuer, target, selector, supply, totalSupply: supply, maxUnits, consumable,
    deadline, valuePerUnit, policy, created: position(event),
    collection: nft ? target : null, tokenId: nft ? BigInt(spec.words[2].value) : null,
  });
  await log(context, event, "Created", id, issuer, owner, supply);
});

// Named issuance emits this immediately after Created. Old and unnamed Actions leave both columns null.
ponder.on("Market:ActionNamed", async ({ context, event }) => {
  const { id, name, description } = event.args;
  await context.db.update(action, { id }).set({ name, description });
});

// Initial mints precede Created. Balance reconstruction uses only ERC1155 events,
// including repeated IDs in a batch. Only burns change supply after issuance.
async function move(context: Context, event: LogEvent, kind: string, from: Address, to: Address,
  id: bigint, quantity: bigint, index = 0) {
  if (quantity === 0n) return;
  if (from !== zeroAddress) {
    await context.db.update(holding, { account: from, id }).set(row => ({ balance: row.balance - quantity }));
  }
  if (to !== zeroAddress) {
    await context.db.insert(holding).values({ account: to, id, balance: quantity })
      .onConflictDoUpdate(row => ({ balance: row.balance + quantity }));
  } else {
    await context.db.update(action, { id }).set(row => ({ totalSupply: row.totalSupply - quantity }));
  }
  await log(context, event, kind, id, from, to, quantity, 0n, index);
}

ponder.on("Market:TransferSingle", async ({ context, event }) => {
  const { from, to, id, value } = event.args;
  await move(context, event, "TransferSingle", from, to, id, value);
});

ponder.on("Market:TransferBatch", async ({ context, event }) => {
  const { from, to, ids, values } = event.args;
  for (let i = 0; i < ids.length; ++i) {
    await move(context, event, "TransferBatch", from, to, ids[i], values[i], i);
  }
});

ponder.on("Market:AskSet", async ({ context, event }) => {
  const { id, seller: maker, quantity, price, orderId } = event.args;
  // AskSet omits the floor. Only the ask surviving at block end needs a floor.
  // Earlier versions in this block will be removed, fully filled or replaced.
  const current = await context.client.readContract({
    address: release.market, abi: native.nativeMarketAbi, functionName: "askOf", args: [id, maker],
  });
  const values = { quantity, price, orderId, minNetPerUnit: current.orderId === orderId ? current.minNetPerUnit : 0n };
  await context.db.insert(book).values({ id, maker, bid: false, ...values }).onConflictDoUpdate(values);
  await log(context, event, "AskSet", id, maker, zeroAddress, quantity, quantity * price);
});

ponder.on("Market:BidSet", async ({ context, event }) => {
  const { id, bidder: maker, quantity, price, orderId } = event.args;
  // BidSet replaces the whole outstanding commitment. Its gross is not a deposit delta.
  const values = { quantity, price, orderId, minNetPerUnit: 0n };
  await context.db.insert(book).values({ id, maker, bid: true, ...values }).onConflictDoUpdate(values);
  await log(context, event, "BidSet", id, maker, zeroAddress, quantity, quantity * price);
});

ponder.on("Market:AskRemoved", async ({ context, event }) => {
  const { id, seller } = event.args;
  await context.db.delete(book, { id, maker: seller, bid: false });
  await log(context, event, "AskRemoved", id, seller, zeroAddress);
});

ponder.on("Market:BidCanceled", async ({ context, event }) => {
  const { id, bidder, amount } = event.args;
  await context.db.delete(book, { id, maker: bidder, bid: true });
  await log(context, event, "BidCanceled", id, bidder, zeroAddress, 0n, amount);
});

ponder.on("Market:Traded", async ({ context, event }) => {
  const { id, seller, buyer, quantity, againstBid, gross, net } = event.args;
  const key = { id, maker: againstBid ? buyer : seller, bid: againstBid };
  const order = await context.db.find(book, key);
  if (!order || order.quantity < quantity || order.price * quantity !== gross) {
    throw new Error("Trade does not match the indexed order. Check the Market creation block.");
  }
  if (order.quantity === quantity) await context.db.delete(book, key);
  else await context.db.update(book, key).set({ quantity: order.quantity - quantity });
  await log(context, event, "Traded", id, seller, buyer, quantity, gross, 0, net);
});

ponder.on("Market:Executed", async ({ context, event }) => {
  const { id, holder, beneficiary, units, resultHash, receiptId } = event.args;
  if (receiptId !== 0n) await context.db.insert(receipt).values({
    id: receiptId, actionId: id, holder, beneficiary, quantity: units, resultHash, claimed: false,
  });
  await log(context, event, "Executed", id, holder, beneficiary, units);
});

ponder.on("Market:ReceiptClaimed", async ({ context, event }) => {
  const { receiptId: id, recipient } = event.args;
  const row = await context.db.update(receipt, { id }).set({ claimed: true });
  await log(context, event, "ReceiptClaimed", row.actionId, row.holder, recipient, 1n);
});

// Book edits, fills, and execution proceeds share a vault. Count only Payments events.
ponder.on("Payments:Credited", async ({ context, event }) => {
  const { source, recipient, amount } = event.args;
  await context.db.insert(credit).values({ account: recipient, amount })
    .onConflictDoUpdate(row => ({ amount: row.amount + amount }));
  await log(context, event, "Credited", 0n, source, recipient, 0n, amount);
});

ponder.on("Payments:Withdrawn", async ({ context, event }) => {
  const { owner, recipient, amount } = event.args;
  if (amount) await context.db.update(credit, { account: owner }).set(row => ({ amount: row.amount - amount }));
  await log(context, event, "Withdrawn", 0n, owner, recipient, 0n, amount);
});

ponder.on("head:block", async ({ context, event }) => {
  const { number: block, timestamp } = event.block;
  await context.db.insert(head).values({ id: 1, block, timestamp }).onConflictDoUpdate({ block, timestamp });
});
