import { describe, expect, it } from "vitest";
import { getAddress, parseAbi, type Hex } from "viem";
import { actions } from "@market/protocol";
import { controls, functionsFromAbi, matchingSignature } from "./actionInterface";
import deployment from "../public/docs/sepolia-1.0.json";
import payments from "../public/docs/abi/1.0/Payments.json";

const { Payments, Income } = deployment.contracts;
const settings = {
  target: getAddress(Payments.address),
  targetHash: Payments.runtimeHash as Hex,
  surplusRecipient: getAddress(Income.address),
};

describe("Action interface", () => {
  it("keeps overloads separate and ignores unsupported layouts and non-function entries", () => {
    const abi = parseAbi([
      "function write(address to, uint24 value)",
      "function write(bool enabled)",
      "function write(bytes data)",
      "function write(uint256[] values)",
      "function write(bool,bool,bool,bool,bool,bool,bool,bool,bool)",
      "event Written(address to)",
    ]);
    expect(functionsFromAbi(abi)).toEqual([
      "function write(address to, uint24 value)",
      "function write(bool enabled)",
    ]);
    expect(() => functionsFromAbi("not an array")).toThrow();
  });

  it("requires the selector, value, argument sources and width to match before applying names", () => {
    const spec = actions.defineAction({
      ...settings,
      fn: parseAbi(["function depositFor(address to) payable"])[0],
      args: [actions.Beneficiary],
      valuePerUnit: 1n,
    });
    const signatures = functionsFromAbi(payments);
    expect(matchingSignature(spec, signatures)).toBe("function depositFor(address to) payable");
    expect(matchingSignature(spec, ["function depositFor(address to)"])).toBeUndefined();
    expect(
      matchingSignature(spec, [...signatures, "function depositFor(address other) payable"]),
    ).toBeUndefined();
    expect(
      matchingSignature({ ...spec, words: [{ ...spec.words[0]!, source: 4 }] }, signatures),
    ).toBeUndefined();
    const unknown = controls(spec, "function update(uint256 n)");
    expect(unknown.matched).toBe(false);
    expect(unknown.beneficiaries).toHaveLength(1);
    expect(unknown.label("Beneficiary", "Beneficiary")).toBe("Beneficiary");
    expect(unknown.number).toBeUndefined();
  });

  it("groups repeated roles and keeps the spec in control with or without a declaration", () => {
    const signature =
      "function callMany(address owner, address to, address backup, address self, uint16 amount, bool flag, bytes2 key)";
    const spec = actions.defineAction({
      ...settings,
      fn: parseAbi([signature])[0],
      supply: 3n,
      maxUnits: 2n,
      args: [
        actions.Holder,
        actions.Beneficiary,
        actions.Beneficiary,
        actions.Self,
        actions.Units,
        actions.number(0n, 1n),
        "0x00ab",
      ],
    });
    const typed = controls(spec, signature);
    expect(typed.number?.type).toBe("bool");
    expect(typed.label("Beneficiary", "Beneficiary")).toBe("Beneficiary · to, backup");
    expect(typed.units).toHaveLength(1);
    expect(controls(spec, "").slots.map((s) => s.source)).toEqual(typed.slots.map((s) => s.source));
    expect(matchingSignature({ ...spec, maxNumber: 2n }, [signature])).toBeUndefined();
    expect(matchingSignature({ ...spec, maxUnits: 65536n, supply: 65536n }, [signature])).toBeUndefined();
  });
});
