import { describe, expect, it } from "vitest";
import { decodeFunctionData, zeroAddress } from "viem";
import { nativePaymentsAbi, nativePayoutData } from "../src/native";

const owner = "0x1111111111111111111111111111111111111111";

describe("full payout to the credit owner", () => {
  it("encodes only the account, regardless of balance", () => {
    const data = nativePayoutData(owner, 1n, 1n);
    expect(nativePayoutData(owner, 100n, 100n)).toBe(data);
    expect(decodeFunctionData({ abi: nativePaymentsAbi, data })).toEqual({
      functionName: "withdrawFor",
      args: [owner],
    });
  });

  it("requires a positive unchanged balance and nonzero owner for the preview", () => {
    expect(() => nativePayoutData(zeroAddress, 1n, 1n)).toThrow("Invalid payout account");
    expect(() => nativePayoutData(owner, 0n, 0n)).toThrow("No credit remains");
    expect(() => nativePayoutData(owner, 2n, 0n)).toThrow("No credit remains");
    expect(() => nativePayoutData(owner, 2n, 1n)).toThrow("changed");
    expect(() => nativePayoutData(owner, 2n, 3n)).toThrow("changed");
  });
});
