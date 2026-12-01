import { describe, expect, it } from "vitest";
import { decodeAbiParameters, getAddress, type Address } from "viem";
import {
  Side, SaleMode, artworkOperation, bidConfigParam, decodeExchangeConfig, decodeReservedConfig,
  decodeSaleConfig, encodeReservedConfig, exchangeSide, saleConfigParam, saleInput, bidInput,
  scheduleParam,
} from "../src/config";
import * as tx from "../src/tx";
import type { Deployment } from "../src/addresses";

const A = (n: number) => getAddress(`0x${n.toString(16).padStart(40, "0")}`) as Address;
const d = { exchange: A(0xe), reservedAction: A(0x5) } as unknown as Deployment;
const sched = { startPrice: 10n ** 18n, endPrice: 5n * 10n ** 17n, startTime: 100n, endTime: 200n };

describe("exchange config round-trips", () => {
  it("sale config survives encode/decode", () => {
    const spec = tx.saleSpec(d, { nft: A(2), tokenId: 7n, schedule: sched, maxRoyaltyBps: 500 });
    expect(spec).toEqual({ action: d.exchange, deadline: 0n, config: spec.config });
    expect(exchangeSide(spec.config)).toBe(Side.Sale);
    const c = decodeSaleConfig(spec.config);
    expect(c).toEqual({ side: Side.Sale, nft: A(2), tokenId: 7n, schedule: sched, maxFeeBps: 100, maxRoyaltyBps: 500 });
    // Fixed-size layout: 9 words (side, nft, tokenId, 4 schedule words, maxFeeBps, maxRoyaltyBps).
    expect((spec.config.length - 2) / 2).toBe(9 * 32);
  });

  it("bid config survives encode/decode", () => {
    const spec = tx.bidSpec(d, { nft: A(2), schedule: sched, anyToken: false, tokenId: 9n, maxExecutions: 3n });
    expect(exchangeSide(spec.config)).toBe(Side.Bid);
    const c = decodeExchangeConfig(spec.config);
    expect(c).toEqual({ side: Side.Bid, nft: A(2), anyToken: false, tokenId: 9n, schedule: sched, maxFeeBps: 100, maxExecutions: 3n, minActionTimeLeft: 0n });
  });

  it("both config schedules match the AST-derived schedule", () => {
    for (const p of [saleConfigParam, bidConfigParam]) {
      const schedComp = (p.components.find((x) => x.name === "schedule") as { components: readonly unknown[] }).components;
      expect(JSON.stringify(schedComp)).toBe(JSON.stringify(scheduleParam.components));
    }
  });
});

describe("reserved round-trips", () => {
  it("reserved", () => {
    const c = { target: A(4), operation: "0xdeadbeef" as const, price: 10n ** 17n, targetValue: 10n ** 16n, ownerOnly: true };
    expect(decodeReservedConfig(encodeReservedConfig(c))).toEqual(c);
  });
  it("artwork operation matches Artwork.operation's abi.encode(tokenId, kind, allowed)", () => {
    expect(decodeAbiParameters([{ type: "uint256" }, { type: "uint8" }, { type: "uint256" }], artworkOperation(1n, 0, 8n))).toEqual([1n, 0, 8n]);
  });
});

describe("creation calls", () => {
  it("create passes the owner, zero meaning the caller", () => {
    const spec = tx.saleSpec(d, { nft: A(2), tokenId: 7n, schedule: sched, maxRoyaltyBps: 0 });
    expect(tx.create(d, spec).args).toEqual([spec, "0x0000000000000000000000000000000000000000"]);
    expect(tx.create(d, spec, 5n, A(9))).toMatchObject({ functionName: "create", args: [spec, A(9)], value: 5n });
    expect(tx.createMany(d, [spec, spec], A(9))).toMatchObject({ functionName: "createMany", args: [[spec, spec], A(9)] });
  });
});

describe("execution inputs", () => {
  it("sale/bid inputs decode", () => {
    const sale = [{ type: "uint8" }, { type: "address" }, { type: "uint256" }, { type: "uint64" }] as const;
    expect(decodeAbiParameters(sale, saleInput(SaleMode.Buy, A(3), 5n, 9n))).toEqual([1, A(3), 5n, 9n]);
    expect(decodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "address" }], bidInput(1n, 2n, A(3)))).toEqual([1n, 2n, A(3)]);
  });
  it("sale calls pick the mode: buy claims, buyActionsToken does not, claim is free", () => {
    const sale = [{ type: "uint8" }, { type: "address" }, { type: "uint256" }, { type: "uint64" }] as const;
    const mode = (c: { args: readonly [`0x${string}`] }) => decodeAbiParameters(sale, c.args[0])[0];
    expect(mode(tx.buy(A(7), A(3), 5n))).toBe(SaleMode.BuyAndClaim);
    expect(tx.buy(A(7), A(3), 5n).value).toBe(5n);
    expect(mode(tx.buyActionsToken(A(7), A(3), 5n))).toBe(SaleMode.Buy);
    expect(mode(tx.claim(A(7), A(3)))).toBe(SaleMode.Claim);
    expect(tx.claim(A(7), A(3)).value).toBe(0n);
    expect(tx.setAsk(d, A(7), sched, 0n, 500)).toMatchObject({ address: A(0xe), functionName: "setAsk", args: [A(7), sched, 0n, 500] });
    expect(tx.cancelAsk(d, A(7))).toMatchObject({ address: A(0xe), functionName: "cancelAsk", args: [A(7)] });
  });
});

describe("preset validation (trust boundary)", () => {
  it("rejects a collection-wide bid that also names a token", () => {
    expect(() => tx.bidSpec(d, { nft: A(2), schedule: sched, anyToken: true, tokenId: 5n, maxExecutions: 1n })).toThrow(/collection-wide/i);
  });
  it("requires minActionTimeLeft 0 for an ordinary NFT bid", () => {
    expect(() => tx.bidSpec(d, { nft: A(2), schedule: sched, anyToken: false, tokenId: 5n, maxExecutions: 1n, minActionTimeLeft: 60n })).toThrow(/minActionTimeLeft/i);
  });
  it("forbids collection-wide bids on Actions tokens", () => {
    expect(() => tx.bidSpec(d, { nft: A(2), schedule: sched, anyToken: true, maxExecutions: 1n, isActionsCollection: true })).toThrow(/Actions/i);
  });
  it("rejects an invalid time window", () => {
    expect(() => tx.saleSpec(d, { nft: A(2), tokenId: 1n, schedule: { ...sched, startTime: 300n, endTime: 200n }, maxRoyaltyBps: 0 })).toThrow(/ends before/i);
  });
  it("rejects an empty reserved operation", () => {
    expect(() => tx.reservedSpec(d, { target: A(4), operation: "0x", price: 1n, targetValue: 0n })).toThrow(/empty/i);
  });
  it("rejects targetValue above price", () => {
    expect(() => tx.reservedSpec(d, { target: A(4), operation: "0xaa", price: 1n, targetValue: 2n })).toThrow(/targetValue/i);
  });
});
