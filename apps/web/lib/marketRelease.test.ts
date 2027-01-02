import { expect, it } from "vitest";
import { fromManifest, isRelease, marketPath, marketRoute } from "./marketRelease";
import current from "../public/docs/sepolia-1.0.json";

const d = fromManifest(current);
const other = "0x1111111111111111111111111111111111111111";

it("prefixes and resolves links on the one Market", () => {
  for (const resource of ["action", "receipt", "a", "c"]) {
    const path = [resource, String(1n << 160n)];
    const href = marketPath(d, "/" + path.join("/"));
    expect(href).toBe("/1.0/" + path.join("/"));
    expect(marketRoute(d, href.slice(1).split("/"))).toEqual({ d, path });
    expect(marketPath(d, href)).toBe(href);
  }
  expect(marketRoute(d, []).d).toBe(d);
  expect(marketPath(d, "/docs")).toBe("/docs");
  expect(marketPath(d, "/sell?nft=0x1")).toBe("/1.0/sell?nft=0x1");
});

it("requires exact chain, address and runtime identity", () => {
  expect(isRelease(d)).toBe(true);
  expect(isRelease({ ...d, market: other })).toBe(false);
  expect(isRelease({ ...d, runtimeHash: ("0x" + "11".repeat(32)) as `0x${string}` })).toBe(false);
  expect(isRelease({ ...d, chainId: 1 })).toBe(false);
});

it("refuses other versions and unverified identities", () => {
  for (const version of ["1.0.0", "1.1.0", "1.2.0"]) expect(() => marketRoute(d, [version, "actions"])).toThrow();
  for (const path of [[], ["1.0"], ["receipt", "1"]]) {
    expect(() => marketRoute({ ...d, chainId: 1 }, path)).toThrow();
    expect(() => marketRoute({ ...d, market: other }, path)).toThrow();
  }
});
