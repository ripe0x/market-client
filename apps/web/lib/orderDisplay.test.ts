import { expect, test } from "vitest";
import { expiresSoon, priceNow, pricingText, priceTrack } from "./orderDisplay";

const order = (startPrice: string, endPrice: string, startTime: number, endTime: number) =>
  ({ schedule: { startPrice, endPrice, startTime, endTime } });
const E = (n: string) => (BigInt(Math.round(Number(n) * 100)) * 10n ** 16n).toString();

test("states direction, end price and time; nothing once the price no longer moves", () => {
  const falling = order(E("2.4"), E("0.8"), 1000, 2000);
  const rising = order(E("1.5"), E("2"), 1000, 2000);
  expect(pricingText(falling, 1500n)).toMatch(/^Falls to 0\.80 ETH by /);
  expect(pricingText(rising, 1500n)).toMatch(/^Rises to 2\.00 ETH by /);
  expect(pricingText(falling, 500n)).toMatch(/^Falls to 0\.80 ETH from /);
  expect(pricingText(falling, 2000n)).toBeNull();
  expect(pricingText(order(E("1"), E("1"), 0, 0), 1500n)).toBeNull();
});

test("track puts the low price left and the current price on the axis", () => {
  const falling = order(E("0.8"), E("0.1"), 1000, 2000);
  expect(priceTrack(falling, 500n)).toMatchObject({ phase: "before", down: true, start: 1, now: 1 });
  expect(priceTrack(falling, 1500n)).toMatchObject({ phase: "moving", start: 1, now: 0.5 });
  expect(priceTrack(falling, 2500n)).toMatchObject({ phase: "ended", now: 0 });
  expect(priceTrack(order(E("0.01"), E("0.2"), 1000, 2000), 1500n)).toMatchObject({ down: false, start: 0, now: 0.5 });
  expect(priceTrack(order(E("1"), E("1"), 0, 0), 1500n)).toBeNull();
});

test("expiry shows only within a day", () => {
  expect(expiresSoon({ deadline: "0" }, 1000n)).toBeNull();
  expect(expiresSoon({ deadline: "90000" }, 1000n)).toBeNull();
  expect(expiresSoon({ deadline: "5000" }, 1000n)).toMatch(/^Expires /);
  expect(expiresSoon({ deadline: "1000" }, 1000n)).toBeNull();
});

test("a sale's displayed price follows its asking price, not the config schedule (D516)", () => {
  const listed = { ...order(E("1"), E("1"), 0, 0), ask: { schedule: { startPrice: E("2"), endPrice: E("2"), startTime: 0, endTime: 0 }, seller: "0x0000000000000000000000000000000000000001" as const, expiry: 0, maxRoyaltyBps: 500, active: true } };
  expect(priceNow(listed as never, 1500n)).toBe(2n * 10n ** 18n);
  expect(priceNow(order(E("1"), E("1"), 0, 0) as never, 1500n)).toBe(10n ** 18n);
});
