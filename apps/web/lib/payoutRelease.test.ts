import { afterEach, expect, it, vi } from "vitest";
import previous from "../public/docs/sepolia-1.1.0.json";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it.each([1, 11155111])("isolates Market 1.0 on chain %i", async chainId => {
  const market = { ...previous.contracts.Market, address: "0x1111111111111111111111111111111111111111" };
  const release = {
    ...previous, network: chainId === 1 ? "mainnet" : "sepolia", chainId,
    version: "1.0", rehearsal: false, contracts: { ...previous.contracts, Market: market },
  };
  vi.stubEnv("NEXT_PUBLIC_CHAIN_ID", String(chainId));
  vi.stubEnv("NEXT_PUBLIC_RPC_URL", chainId === 1 ? "https://mainnet.gateway.tenderly.co" : "https://gateway.tenderly.co/public/sepolia");
  vi.stubEnv("NEXT_PUBLIC_SELLER_PAYOUT", "1");
  vi.stubEnv("NEXT_PUBLIC_PAYOUT_MANIFEST", JSON.stringify(release));
  vi.stubEnv("NEXT_PUBLIC_NATIVE_MARKET_ADDRESS", market.address);
  vi.stubEnv("NEXT_PUBLIC_NATIVE_MARKET_RUNTIME_HASH", market.runtimeHash);
  const { marketRoute, marketPath, fromManifest, releases } = await import("./marketRelease");
  const d = fromManifest(release);
  expect(releases).toHaveLength(1);
  expect(d.sellerPayout).toBe(true);
  expect(marketPath(d, "/action/5")).toBe("/1.0/action/5");
  expect(marketPath(d, "/1.0/action/5")).toBe("/1.0/action/5");
  expect(marketRoute(d, ["1.0", "action", "5"]).path).toEqual(["action", "5"]);
  for (const version of ["1.0.0", "1.1.0"]) {
    expect(() => marketRoute(d, [version, "receipt", "5"])).toThrow();
  }
  expect(() => marketRoute(d, ["receipt", "5"])).toThrow();
  expect(() => marketRoute({ ...d, sellerPayout: false }, [])).toThrow();
  expect(() => marketRoute(fromManifest(previous), [])).toThrow();
});
