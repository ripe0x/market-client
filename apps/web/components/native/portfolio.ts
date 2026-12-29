import { isAddressEqual, parseEventLogs, type Address, type TransactionReceipt } from "viem";
import { native } from "@market/protocol";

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
  Created: "Action created",
  AskSet: "Listing set",
  AskRemoved: "Listing removed",
  BidSet: "Offer set",
  BidCanceled: "Offer canceled",
  Traded: "Sale",
  Executed: "Action used",
  ReceiptClaimed: "Receipt claimed",
  Credited: "Credit received",
  Withdrawn: "Payout",
};

export function activityLabel(row: { kind: string; from: Address; to: Address }) {
  if (row.kind === "TransferSingle" || row.kind === "TransferBatch") {
    if (BigInt(row.from) === 0n) return "Issued";
    if (BigInt(row.to) === 0n) return "Burned";
    return "Transfer";
  }
  return labels[row.kind] ?? row.kind;
}
