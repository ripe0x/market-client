import { describe, expect, it } from "vitest";
import { zeroAddress } from "viem";
import { accountOutcomes, activityLabel, groupActivity, paidAmount, saleAmounts, type Activity } from "./portfolio";

const owner = "0x1111111111111111111111111111111111111111";
const other = "0x2222222222222222222222222222222222222222";

describe("account activity", () => {
  it("never reports a payout on an empty log list", () => {
    expect(paidAmount({ logs: [] }, other, owner, owner)).toBeUndefined();
  });

  it("distinguishes transfers, issuance and burns and preserves unknown event names", () => {
    for (const kind of ["TransferBatch", "TransferSingle"]) {
      expect(activityLabel({ kind, from: zeroAddress, to: owner })).toBe("Issued");
      expect(activityLabel({ kind, from: owner, to: other })).toBe("Transfer");
      expect(activityLabel({ kind, from: owner, to: zeroAddress })).toBe("Burned");
    }
    expect(activityLabel({ kind: "AskSet", from: owner, to: zeroAddress })).toBe("Listing set");
    expect(activityLabel({ kind: "NewEvent", from: owner, to: other })).toBe("NewEvent");
  });
});

describe("Activity transactions", () => {
  const market = "0x3333333333333333333333333333333333333333";
  const income = "0x4444444444444444444444444444444444444444";
  const transfer: Activity = {
    id: "42", tx: "0xab", timestamp: "123", kind: "TransferSingle",
    from: owner, to: other, quantity: "1", amount: "0",
  };
  const trade: Activity = {
    ...transfer, kind: "Traded", collection: other, amount: "10000000000000000", net: "9400000000000000",
  };
  const credit = (amount: string, to: Activity["to"] = owner): Activity => ({
    ...transfer, kind: "Credited", id: "0", from: market, to, quantity: "0", amount,
  });
  const proceeds = credit("9400000000000000");
  const fee = credit("100000000000000", income);
  const royalty = credit("500000000000000");
  const logs = [trade, transfer, royalty, fee, proceeds];

  it("counts one sale, preserving the full payout breakdown on the seller's page", () => {
    const groups = groupActivity(logs, market, true, owner);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.rows).toEqual(logs);
    const sale = groups[0]!.sales[0]!;
    expect(saleAmounts(sale, owner, income)).toEqual({
      total: 9900000000000000n, fee, royalty, payouts: [fee, royalty],
    });
    expect(saleAmounts(sale, income, income)?.total).toBe(100000000000000n);
    expect(saleAmounts(sale, other, income)?.total).toBe(0n);
  });

  it("keeps nested sales, deposits, and multiple fills of the same Action distinct", () => {
    const inner = { ...trade, id: "43", net: trade.amount, collection: null };
    const deposit = credit("170000");
    const rows = [trade, inner, { ...transfer, id: "43" }, credit(inner.amount), ...logs.slice(1), deposit, ...logs];
    const groups = groupActivity(rows, market, true);
    expect(groups.map(g => [g.id, g.sales.length, g.rows.length])).toEqual([
      ["42", 2, 10], ["43", 1, 3], ["0", 0, 1],
    ]);
    expect(groups[2]!.rows).toEqual([deposit]);
    expect(groupActivity(rows, market, true, undefined, "43")).toHaveLength(1);
    expect(groupActivity(rows, market, true, income).map(g => g.id)).toEqual(["42"]);
  });

  it("does not label a partial, unrelated, or noncanonical payment as a royalty", () => {
    for (const rows of [logs.slice(0, 4), [trade, transfer, royalty, fee, { ...proceeds, from: other } satisfies Activity]]) {
      expect(groupActivity(rows, market, true)[0]!.sales[0]!.credits).toBeUndefined();
    }
    expect(groupActivity(logs, market, false)[0]!.sales[0]!.credits).toBeUndefined();
    const generic = { ...trade, collection: null };
    const sale = groupActivity([generic, ...logs.slice(1)], market, true)[0]!.sales[0]!;
    expect(saleAmounts(sale, owner, income)?.royalty).toBeUndefined();
  });

  it("shows only the account's payments and fills while preserving batch details", () => {
    const payment: Activity = { ...fee, kind: "Withdrawn", from: income };
    const batch: Activity[] = [payment, { ...payment, from: owner, to: owner }];
    const payouts = groupActivity(batch, market, true, owner)[0]!;
    expect(accountOutcomes(payouts, owner).rows).toEqual([batch[1]]);
    expect(payouts.rows).toEqual(batch);
    const extra: Activity = { ...trade, to: income, net: trade.amount };
    const fills = groupActivity([extra, { ...transfer, to: income }, credit(extra.amount), ...logs], market, true)[0]!;
    expect(accountOutcomes(fills, other).sales.map(s => s.trade)).toEqual([trade]);
    expect(accountOutcomes(fills, income).sales).toHaveLength(2);
    expect(accountOutcomes(fills).sales).toHaveLength(2);
  });

  it("deduplicates overlapping pages and pairs a canceled bid with its refund", () => {
    const refund = credit("1000000000000000");
    const cancellation = { ...transfer, kind: "BidCanceled", amount: refund.amount, to: zeroAddress };
    const page = [cancellation, refund].map((row, i) => ({ ...row, position: String(2 - i) }));
    const groups = groupActivity([...page, ...page], market, true);
    expect(groups).toEqual([{ id: "42", rows: page, sales: [] }]);
  });
});
