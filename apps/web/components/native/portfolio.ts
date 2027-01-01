import { isAddressEqual, parseEventLogs, type Address, type TransactionReceipt } from "viem";
import { native } from "@market/protocol";
import type { useBook } from "./data";

export type PositionFilter = "offers" | "nfts" | "actions" | "release";

// Payments calls the recipient before emitting Withdrawn. A callback may
// itself trigger withdrawals. The outer call emits the final matching event.
export function paidAmount(
  receipt: Pick<TransactionReceipt, "logs">,
  payments: Address,
  owner: Address,
  recipient: Address,
) {
  const events = parseEventLogs({
    abi: native.nativePaymentsAbi,
    logs: receipt.logs.filter((log) => isAddressEqual(log.address, payments)),
    eventName: "Withdrawn",
  });
  return events.filter(({ args }) =>
    isAddressEqual(args.owner, owner) && isAddressEqual(args.recipient, recipient),
  ).at(-1)?.args.amount;
}

const labels: Record<string, string> = {
  Created: "Created",
  AskSet: "Listed",
  AskRemoved: "Listing canceled",
  BidSet: "Offered",
  BidCanceled: "Offer canceled",
  Traded: "Sale",
  Executed: "Used",
  ReceiptClaimed: "Receipt claimed",
  Credited: "Added to balance",
  Withdrawn: "Withdrew",
};

export function activityLabel(row: { kind: string; from: Address; to: Address }) {
  if (row.kind === "TransferSingle" || row.kind === "TransferBatch") {
    if (BigInt(row.from) === 0n) return "Received";
    if (BigInt(row.to) === 0n) return "Used";
    return "Transfer";
  }
  // A sale on Market 1.0 pays the seller in the same transaction. Nobody withdrew by hand.
  if (row.kind === "Withdrawn" && isAddressEqual(row.from, row.to)) return "Paid to wallet";
  return labels[row.kind] ?? row.kind;
}

// Older indexes return only the events matching a page or account filter. Never
// infer payouts from that partial list, even when it contains a sale.
export type Activity = NonNullable<ReturnType<typeof useBook>["data"]>["pages"][number]["activity"][number];
export type Sale = { trade: Activity; credits?: Activity[] };
export type Entry = { id: string; rows: Activity[]; sales: Sale[] };

const same = isAddressEqual;

// Preserve the surrounding logs in Details, but describe only this wallet's
// outcomes. One transaction can pay many recipients or fill several orders.
export function accountOutcomes({ rows, sales }: Entry, account?: Address) {
  if (!account) return { rows, sales };
  const involved = (r: Activity) => same(r.from, account) || same(r.to, account);
  return {
    rows: rows.filter(involved),
    sales: sales.filter(s => involved(s.trade) || s.credits?.some(c => same(c.to, account))),
  };
}

// Market._creditSale emits the nonzero seller net followed by up to two
// policy payouts. TransferSingle comes immediately after these credits and
// before the buyer's receiver hook. A hook can complete another sale before
// the outer Traded event, so matching by transaction or proximity alone fails.
function payments(rows: Activity[], move: number, trade: Activity, market: Address) {
  if (trade.net == null || move < 0) return;
  const transfer = rows[move]!;
  if (transfer.quantity !== trade.quantity || !same(transfer.from, trade.from) || !same(transfer.to, trade.to)) return;
  const parts: Activity[] = [];
  let remaining = BigInt(trade.amount);
  for (let i = move - 1; remaining > 0n && parts.length < 3 && i >= 0; i--) {
    const credit = rows[i]!;
    if (credit.kind !== "Credited" || !same(credit.from, market) || credit.amount === "0") return;
    parts.unshift(credit);
    remaining -= BigInt(credit.amount);
  }
  if (remaining !== 0n) return;
  if (trade.net === "0") return parts.length <= 2 ? parts : undefined;
  if (parts[0]?.amount === trade.net && same(parts[0].to, trade.from)) return parts;
}

export function saleAmounts({ trade, credits }: Sale, recipient: Address, income?: Address) {
  if (!credits || trade.net == null) return;
  const total = credits.reduce((sum, c) => same(c.to, recipient) ? sum + BigInt(c.amount) : sum, 0n);
  const payouts = credits.slice(trade.net === "0" ? 0 : 1);
  // Only the canonical NFT policy fixes the order to fee, then royalty.
  // A lone payment to Income could also be a royalty when the fee is zero.
  const royalty = trade.collection && (payouts.length === 2 ||
    (payouts[0] && income && !same(payouts[0].to, income))) ? payouts.at(-1) : undefined;
  const fee = trade.collection && payouts.length === 2 ? payouts[0] : undefined;
  return { total, fee, royalty, payouts };
}

// The API orders logs newest first. Reassemble whole transactions before
// splitting them by Action so that each raw event has exactly one home.
export function groupActivity(
  rows: Activity[], market: Address, complete: boolean, owner?: Address, id?: string,
): Entry[] {
  const txs = new Map<string, Activity[]>();
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.position != null) {
      const key = row.tx + ":" + row.position;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    const events = txs.get(row.tx) ?? [];
    events.push(row);
    txs.set(row.tx, events);
  }
  const result: Entry[] = [];
  for (const events of txs.values()) {
    events.reverse();
    const moves = new Map<string, number>();
    const assigned = new Map<Activity, string>();
    const sales = new Map<Activity, Sale>();
    for (const [i, event] of events.entries()) {
      if (event.kind === "TransferSingle") moves.set(event.id, i);
      if (event.kind === "Traded") {
        const credits = complete ? payments(events, moves.get(event.id) ?? -1, event, market) : undefined;
        for (const c of credits ?? []) assigned.set(c, event.id);
        sales.set(event, { trade: event, credits });
        moves.delete(event.id);
      }
      if (complete && (event.kind === "BidCanceled" || event.kind === "BidSet")) {
        const refund = events[i - 1];
        if (refund?.kind === "Credited" && same(refund.from, market) && same(refund.to, event.from))
          assigned.set(refund, event.id);
      }
    }
    const groups = new Map<string, Entry>();
    for (const row of events.reverse()) {
      const key = assigned.get(row) ?? row.id;
      const group: Entry = groups.get(key) ?? { id: key, rows: [], sales: [] };
      group.rows.push(row);
      const sale = sales.get(row);
      if (sale) group.sales.push(sale);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      if (id && group.id !== id) continue;
      if (owner && !group.rows.some(r => same(r.from, owner) || same(r.to, owner))) continue;
      result.push(group);
    }
  }
  return result;
}
