import { describe, expect, it } from "vitest";
import {
  encodeFunctionData, keccak256, maxUint256, parseAbiItem, toHex, zeroAddress, zeroHash,
} from "viem";
import {
  Beneficiary, Holder, Self, Units, defineAction, describeAction, matches, number, previewsAs, sameTerms,
} from "../src/actions";

const target = "0x1111111111111111111111111111111111111111";
const user = "0x2222222222222222222222222222222222222222";
const settings = { target, targetHash: keccak256("0x6000"), surplusRecipient: user } as const;
const transfer = parseAbiItem("function transferFrom(address from,address to,uint256 tokenId)");
const paint = parseAbiItem("function paint(uint24 color)");
const mint = parseAbiItem("function mint(address to,uint8 quantity)");
const delivery = defineAction({ ...settings, fn: transfer, args: [Self, Beneficiary, 2n] });
const preview = encodeFunctionData({ abi: [transfer], args: [target, user, 2n] });

describe("readable Action terms", () => {
  it("preserves the wire format and distinguishes a chosen recipient from a fixed one", () => {
    expect(delivery).toEqual({
      target, targetHash: settings.targetHash, surplusTo: user, selector: "0x23b872dd",
      words: [{source: 1, value: zeroHash}, {source: 3, value: zeroHash}, {source: 0, value: toHex(2n, {size: 32})}],
      minNumber: 0n, maxNumber: 0n, supply: 1n, maxUnits: 1n, consumable: true, deadline: 0n,
      valuePerUnit: 0n, policy: zeroAddress, policyHash: zeroHash, policyConfig: "0x",
    });
    const fixed = defineAction({ ...settings, fn: transfer, args: [Self, user, 2n] });
    expect(matches(delivery, fixed)).toBe(false);
    expect(matches(delivery, {...delivery, target: user})).toBe(false);
    expect(matches(delivery, {...delivery, consumable: false})).toBe(true);
    expect(sameTerms(delivery, {...delivery, consumable: false})).toBe(false);
    expect(sameTerms(delivery, {...delivery, targetHash: keccak256("0x6001")})).toBe(false);
    const shown = describeAction(delivery, transfer, preview);
    expect(shown.rule).toBe("transferFrom(Self, Beneficiary, 2)");
    expect(shown.slots[1]).toEqual({ name: "to", type: "address", source: "Beneficiary", value: "Beneficiary", resolved: user });
    expect(shown.resolved).toBe(`transferFrom(${target}, ${user}, 2)`);
    expect(describeAction(fixed, transfer, preview).resolved).toBe(shown.resolved);
    expect(previewsAs(preview, transfer, [target, user, 2n])).toBe(true);
    expect(previewsAs(preview, transfer, [target, user, 1n])).toBe(false);
  });

  it("round trips literal zero, booleans, fixed bytes, full integers and a repeated binding", () => {
    const fn = parseAbiItem("function update(bytes2,bool,address,uint256,uint8,address,address,address)");
    const spec = defineAction({ ...settings, fn, args: ["0x00f0", false, zeroAddress, maxUint256, 0n, Holder, Holder, Self] });
    expect(describeAction(spec, fn).rule).toBe(`update(0x00f0, false, ${zeroAddress}, ${maxUint256}, 0, Holder, Holder, Self)`);
    const data = encodeFunctionData({abi:[fn],args:["0x00f0",false,zeroAddress,maxUint256,0,user,target,target]});
    expect(describeAction(spec, fn, data).resolved).toBeNull();
    const clear = parseAbiItem("function clear()");
    const empty = defineAction({ ...settings, fn: clear, args: [] });
    expect(describeAction(empty, clear, empty.selector).resolved).toBe("clear()");
  });

  it("resolves a bounded boolean choice and rejects incompatible ETH or bounds", () => {
    const fn = parseAbiItem("function setMinting(bool open)");
    const args = [number(0n, 1n)];
    const toggle = defineAction({ ...settings, fn, args });
    for (const open of [false, true]) {
      const data = encodeFunctionData({ abi: [fn], args: [open] });
      expect(describeAction(toggle, fn, data)).toMatchObject({
        matched: true, rule: "setMinting(Number(0…1))", resolved: `setMinting(${open})`,
      });
    }
    expect(() => defineAction({ ...settings, fn, args: [number(0n, 2n)] })).toThrow();
    expect(describeAction({ ...toggle, maxNumber: 2n }, fn).matched).toBe(false);
    expect(() => defineAction({ ...settings, fn, args, valuePerUnit: 1n })).toThrow(/payable/);
    const payable = parseAbiItem("function setMinting(bool open) payable");
    const paid = defineAction({ ...settings, fn: payable, args, valuePerUnit: 1n });
    expect(describeAction(paid, payable).matched).toBe(true);
    expect(describeAction(paid, fn).matched).toBe(false);
  });

  it("keeps numeric choice distinct from unit quantity and checks both widths", () => {
    const edit = defineAction({ ...settings, fn: paint, args: [number(3n, 0xffffffn)] });
    expect(describeAction(edit, paint).rule).toBe("paint(Number(3…16777215))");
    expect(matches(edit, {...edit, minNumber: 4n})).toBe(false);
    const dark = encodeFunctionData({abi:[paint],args:[2]});
    expect(describeAction(edit, paint, dark).resolved).toBeNull();
    const edition = defineAction({ ...settings, fn: mint, args: [Beneficiary, Units], supply: 300n, maxUnits: 255n });
    expect(describeAction(edition, mint).rule).toBe("mint(Beneficiary, Units)");
    expect(()=>defineAction({ ...settings, fn: mint, args:[user,Units], supply:300n, maxUnits:256n })).toThrow();
    expect(()=>defineAction({ ...settings, fn: paint, args:[number(1n, 0n)] })).toThrow();
    expect(()=>defineAction({ ...settings, fn: paint, args:[number(0n, 1n << 24n)] })).toThrow();
    expect(()=>defineAction({ ...settings, fn: paint, args:[1n << 24n] })).toThrow();
    expect(()=>defineAction({ ...settings, fn: parseAbiItem("function f(uint8,uint8)"),
      args:[number(0n,0n),number(0n,0n)] })).toThrow();
  });

  it("shows raw terms for unknown or incompatible interfaces and rejects mismatched previews", () => {
    const raw = describeAction(delivery);
    expect(raw.matched).toBe(false);
    expect(raw.rule).toBe(`0x23b872dd(Self, Beneficiary, ${delivery.words[2]!.value})`);
    expect(describeAction(delivery, paint)).toEqual(raw);
    expect(describeAction({...delivery, maxNumber: 2n}, transfer).matched).toBe(false);
    const bad = {...delivery, words: [{source: 1, value: toHex(1n,{size:32})}, ...delivery.words.slice(1)]};
    expect(describeAction(bad, transfer).matched).toBe(false);
    const wrongToken = encodeFunctionData({abi:[transfer],args:[target,user,3n]});
    for (const data of [wrongToken, "0x", `${preview}00`, `0xdeadbeef${preview.slice(10)}`] as const)
      expect(describeAction(delivery, transfer, data).resolved).toBeNull();
  });

  it("requires a flat ABI, compatible roles, exact literals and valid issuance terms", () => {
    const input = {...settings, fn: paint, args: [0n]};
    const legacy = {...input, cancelable: true};
    expect(()=>defineAction(legacy)).toThrow(/Unknown/);
    expect(()=>defineAction({...input, args: [Self]})).toThrow();
    expect(()=>defineAction({...input, args: []})).toThrow();
    expect(()=>defineAction({...input, fn: parseAbiItem("function f(bytes)"), args:["0xab"]})).toThrow();
    expect(()=>defineAction({...input, fn: parseAbiItem("function f(bytes2)"), args:["0xab"]})).toThrow();
    expect(()=>defineAction({...input, fn: parseAbiItem("function f(bool)"), args:[1n]})).toThrow();
    expect(()=>defineAction({...input, fn: parseAbiItem("function f(address)"), args:[Units]})).toThrow();
    expect(()=>defineAction({...input, fn: parseAbiItem("function f(uint8,uint8,uint8,uint8,uint8,uint8,uint8,uint8,uint8)"),
      args:Array(9).fill(0n)})).toThrow();
    for (const invalid of [{supply:0n},{maxUnits:0n},{maxUnits:2n},{deadline:1n<<64n},{targetHash:zeroHash},
      {surplusRecipient:zeroAddress},{policy:target},{policyConfig:"0x01"},{supply:2n,maxUnits:2n,valuePerUnit:maxUint256}] as const)
      expect(()=>defineAction({...input,...invalid})).toThrow();
  });
});
