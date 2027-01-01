import { expect, it } from "vitest";
import { fromManifest, isV110, marketPath, marketRoute } from "./marketRelease";
import { ethereum } from "./mainnet";
import original from "../public/docs/sepolia.json";
import current from "../public/docs/sepolia-1.1.0.json";

const d = fromManifest(current);
const previous = fromManifest(original);

it("keeps legacy links on the original Market, even when both issued the same receipt", () => {
  const id = String(1n << 160n);
  for (const resource of ["action", "receipt", "a", "c"]) {
    const path = [resource, id];
    expect(marketRoute(d, path)).toEqual({ d: previous, path });
    for (const deployment of [d, previous]) {
      const href = marketPath(deployment, "/" + path.join("/"));
      expect(marketRoute(d, href.slice(1).split("/"))).toEqual({ d: deployment, path });
      expect(marketPath(d, href)).toBe(href);
    }
  }
  expect(marketRoute(d, []).d).toBe(d);
  expect(marketPath(d, "/docs")).toBe("/docs");
  expect(marketPath(previous, "/sell?nft=0x1")).toBe("/1.0.0/sell?nft=0x1");
  expect(() => marketRoute(previous, ["1.1.0", "receipt", id])).toThrow();
});

it("requires exact chain, address and runtime identity for 1.1.0", () => {
  expect(isV110(d)).toBe(true);
  expect(isV110(previous)).toBe(false);
  expect(isV110({ ...d, market: previous.market })).toBe(false);
  expect(isV110({ ...d, runtimeHash: previous.runtimeHash })).toBe(false);
  expect(isV110({ ...d, chainId: 1 })).toBe(false);
});

it("refuses unknown versions and unverified chain-one identities", () => {
  expect(() => marketRoute(d, ["1.2.0", "actions"])).toThrow();
  for (const path of [[], ["1.1.0"], ["receipt", "1"], ["1.0.0", "actions"]]) {
    expect(() => marketRoute({ ...d, chainId: 1 }, path)).toThrow();
  }
});

// Run this case in the isolated build with a manifest derived from real fork receipts.
if (ethereum) {
  const main = fromManifest(ethereum);
  it("scopes shared versions and unversioned links to the configured Ethereum Market", () => {
    expect(isV110(main)).toBe(true);
    for (const resource of ["action", "receipt", "a", "c"]) {
      const path = [resource, String(1n << 160n)];
      expect(marketRoute(main, path)).toEqual({ d: main, path });
      expect(marketRoute(main, ["1.1.0", ...path])).toEqual({ d: main, path });
      expect(marketPath(main, "/" + path.join("/"))).toBe("/1.1.0/" + path.join("/"));
      expect(() => marketRoute(main, ["1.0.0", ...path])).toThrow();
    }
    expect(() => marketRoute({ ...main, nftListings: d.nftListings }, [])).toThrow();
    expect(() => marketRoute({ ...main, nftPolicy: d.nftPolicy }, [])).toThrow();
    expect(() => marketRoute({ ...main, runtimeHash: d.runtimeHash }, [])).toThrow();
  });
}
