import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { createPublicClient, http, keccak256, parseAbi, parseEther, type Address } from "viem";
import { native } from "@market/protocol";
import type { demo } from "../lib/localDemo";

test("Trade three print studio Actions and resell the reusable control", async ({ page, baseURL }, info) => {
  const path = process.env.STUDIO_MANIFEST;
  test.skip(!path || info.project.name !== "desktop", "One fresh private studio, including a mobile resale");
  expect(baseURL).toBe("http://127.0.0.1:3146");
  const fixture: NonNullable<typeof demo> = JSON.parse(readFileSync(path!, "utf8"));
  const [a, b, artist] = fixture.wallets.map((w) => w.address) as [Address, Address, Address];
  const pub = createPublicClient({ transport: http("http://127.0.0.1:18545"), cacheTime: 0 });
  expect(await pub.getChainId()).toBe(31337);
  expect(await pub.request({ method: "web3_clientVersion" })).toMatch(/^anvil\//i);
  expect(keccak256((await pub.getCode({ address: fixture.target }))!)).toBe(fixture.targetHash);
  const press = {
    address: fixture.target,
    abi: parseAbi([
      "function current() view returns (uint16,bool,address)",
      "function ownerOf(uint256) view returns (address)",
      "function printed() view returns (uint256)",
      "function tokenURI(uint256) view returns (string)",
      "function edition(uint256) view returns (uint16,bool,address)",
    ]),
  };
  const market = { address: fixture.market, abi: native.nativeMarketAbi };
  const credit = (address: Address) =>
    pub.readContract({
      address: fixture.payments,
      abi: native.nativePaymentsAbi,
      functionName: "creditOf",
      args: [address],
    });
  const balance = (i: number, who: Address) =>
    pub.readContract({
      ...market,
      functionName: "balanceOf",
      args: [who, BigInt(fixture.listings[i]!.address)],
    });
  const [aCredit, artistCredit] = await Promise.all([credit(a), credit(artist)]);
  const current = () => pub.readContract({ ...press, functionName: "current" });
  expect(await current()).toEqual([236, false, artist]);
  expect(await pub.readContract({ ...press, functionName: "printed" })).toBe(0n);
  const choose = page.getByLabel("Local test wallet");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  async function open(i: number) {
    const item = fixture.listings[i]!;
    await page.getByRole("heading", { name: item.label, exact: true }).click();
    await expect(page.getByText("Local ABI", { exact: true })).toBeVisible();
    await expect(page.getByText(fixture.functions[i]!.name, { exact: true })).toBeVisible();
    await button("Buy and use").click();
  }
  async function confirm() {
    const block = await pub.getBlockNumber();
    await button("Review").click();
    await expect(button("Confirm")).toBeEnabled();
    expect(await pub.getBlockNumber()).toBe(block);
    await button("Confirm").click();
    await expect(page.getByRole("status").filter({ hasText: "Transaction confirmed." })).toBeVisible();
    expect(await pub.getBlockNumber()).toBe(block + 1n);
  }
  const studio = async () => {
    await page
      .getByRole("link", { name: /Print studio/i })
      .first()
      .click();
    await expect(page.getByRole("heading", { name: "Print studio" })).toBeVisible();
  };
  async function list(price: string) {
    await button("List for sale").click();
    await page.getByLabel("Price per unit (ETH)").fill(price);
    await confirm();
  }
  await page.goto("/studio");
  await expect(choose).toHaveValue(a);
  const image = page.getByAltText("Interference live proof");
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await open(0);
  await page.getByLabel(/Your choice · degrees/).fill("14");
  await confirm();
  expect(await current()).toEqual([14, false, a]);
  expect(await balance(0, a)).toBe(1n);
  await list("0.04");
  await studio();
  await open(1);
  await page.getByLabel(/Your choice · enabled/).selectOption("1");
  await confirm();
  expect(await current()).toEqual([14, true, a]);
  expect(await balance(1, artist)).toBe(7n);
  await studio();
  await open(2);
  await page.getByLabel("Quantity", { exact: true }).fill("3");
  await page.getByLabel(/Units to use now · copies/).fill("2");
  await page.getByLabel(/Beneficiary · recipient/).fill(b);
  await confirm();
  expect(await balance(2, a)).toBe(1n);
  expect(await balance(2, artist)).toBe(21n);
  expect(await credit(artist)).toBe(artistCredit + parseEther("0.055"));
  const snapshot = await pub.readContract({ ...press, functionName: "tokenURI", args: [1n] });
  for (const id of [1n, 2n]) {
    expect(await pub.readContract({ ...press, functionName: "ownerOf", args: [id] })).toBe(b);
    expect(await pub.readContract({ ...press, functionName: "edition", args: [id] })).toEqual([14, true, a]);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await choose.selectOption(b);
  await expect(choose).toHaveValue(b);
  await studio();
  await open(0);
  await page.getByLabel(/Your choice · degrees/).fill("228");
  await confirm();
  expect(await credit(a)).toBe(aCredit + parseEther("0.04"));
  expect(await balance(0, a)).toBe(0n);
  expect(await balance(0, b)).toBe(1n);
  expect(await current()).toEqual([228, true, b]);
  expect(await pub.readContract({ ...press, functionName: "tokenURI", args: [1n] })).toBe(snapshot);
  await list("0.03");
  await studio();
  await expect(page.getByText(/228° · Negative · Buyer B/)).toBeVisible();
  await expect(page.getByAltText("Interference #2")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  await expect(page.getByText("1 listed by Buyer B")).toBeVisible();
});
