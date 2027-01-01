import { describe, expect, it } from "vitest";
import { getAddress, maxUint256, parseAbi, type Hex } from "viem";
import { actions } from "@market/protocol";
import { feeInput, feePercent, roleCandidate } from "./feeRoles";
import sepolia from "../public/docs/sepolia-1.1.0.json";

const c = sepolia.contracts;
const issuer = getAddress(c.FeePolicy.address);
const base = { surplusRecipient: issuer, consumable: false };
const income = {
  issuer,
  action: getAddress(c.Income.address),
  spec: actions.defineAction({
    ...base,
    target: getAddress(c.Payments.address),
    targetHash: c.Payments.runtimeHash as Hex,
    fn: parseAbi(["function withdraw(address to, uint256 amount)"])[0],
    args: [actions.Beneficiary, actions.number(0n, maxUint256)],
  }),
};
const rate = {
  issuer,
  action: getAddress(c.Rate.address),
  spec: actions.defineAction({
    ...base,
    target: issuer,
    targetHash: c.FeePolicy.runtimeHash as Hex,
    fn: parseAbi(["function setRate(uint16 next)"])[0],
    args: [actions.number(0n, 100n)],
  }),
};

describe("Fee Actions", () => {
  it("round-trips every permitted percentage without rounding", () => {
    for (let bps = 0; bps <= 100; bps++)
      expect(feeInput(feePercent(bps).slice(0, -1))).toBe(BigInt(bps));
    expect(feeInput(".25")).toBe(25n);
    expect(feeInput("1.00")).toBe(100n);
    expect(feePercent(1)).toBe("0.01%");
    for (const value of ["", ".", "0.009", "1.01", "-1", "100", "0x1", "1e-2"])
      expect(() => feeInput(value)).toThrow();
  });

  it("recognizes the release roles while leaving equivalent vouchers generic", () => {
    expect(roleCandidate(c, income)).toBe("Income");
    expect(roleCandidate(c, rate)).toBe("Rate");
    expect(roleCandidate(c, { ...income, action: issuer })).toBeUndefined();
    expect(roleCandidate(c, { ...rate, action: issuer })).toBeUndefined();
  });

  it("rejects different terms or issuers at a release address", () => {
    expect(() => roleCandidate(c, { ...income, issuer: rate.action })).toThrow();
    expect(() => roleCandidate(c, { ...rate, spec: income.spec })).toThrow();
    expect(() => roleCandidate(c, { ...rate, spec: { ...rate.spec, maxNumber: 101n } })).toThrow();
    expect(() => roleCandidate(c, { ...income, spec: { ...income.spec, words: [] } })).toThrow();
  });
});
