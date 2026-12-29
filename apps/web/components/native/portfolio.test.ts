import { describe, expect, it } from "vitest";
import { zeroAddress } from "viem";
import { activityLabel, paidAmount } from "./portfolio";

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
