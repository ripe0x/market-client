import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { createPublicClient, http, keccak256, parseAbi, parseEther, type Address } from "viem";
import { native } from "@market/protocol";
import type { demo } from "../lib/localDemo";
import { machineAbi as abi } from "../lib/machineDemo";

test("Hold, resell, choose a frame and collect both works on the TBAM fork", async ({
  page,
  baseURL,
}, info) => {
  const path = process.env.MACHINE_MANIFEST;
  test.skip(!path || info.project.name !== "desktop", "Dedicated local fork only");
  test.setTimeout(390000);
  expect(baseURL).toBe("http://127.0.0.1:3147");
  const fixture: NonNullable<typeof demo> = JSON.parse(readFileSync(path!, "utf8"));
  const fork = fixture.fork!;
  const pub = createPublicClient({
    transport: http("http://127.0.0.1:18546", { retryCount: 0, fetchOptions: { redirect: "error" } }),
    cacheTime: 0,
  });
  expect(await pub.getChainId()).toBe(31337);
  expect(await pub.request({ method: "web3_clientVersion" })).toMatch(/^anvil\//i);
  const local = (await pub.request({ method: "anvil_nodeInfo" as never })) as unknown as {
    forkConfig: { forkBlockNumber: number; forkUrl: string };
  };
  expect(local.forkConfig.forkBlockNumber).toBe(26679320);
  expect(local.forkConfig.forkUrl).toBe("https://mainnet.gateway.tenderly.co");
  expect((await pub.getBlock({ blockNumber: 26679320n })).hash).toBe(fork.hash);
  const m = fork.machines.find((m) => m.tokenId === 3435)!;
  const key = BigInt(m.action);
  expect(keccak256((await pub.getCode({ address: m.target }))!)).toBe(m.targetHash);
  const [a, b, collector] = fixture.wallets.map((w) => w.address) as [Address, Address, Address];
  const market = { address: fixture.market, abi: native.nativeMarketAbi };
  const original = { address: fork.machine, abi, args: [3435n] } as const;
  const wrapper = { address: m.target, abi };
  const credit = (who: Address) =>
    pub.readContract({
      address: fixture.payments,
      abi: native.nativePaymentsAbi,
      functionName: "creditOf",
      args: [who],
    });
  const edition = (who: Address) =>
    pub.readContract({
      address: fork.editions,
      abi: parseAbi(["function balanceOf(address,uint256) view returns(uint256)"]),
      functionName: "balanceOf",
      args: [who, 3435n],
    });
  const balance = (who: Address) =>
    pub.readContract({ ...market, functionName: "balanceOf", args: [who, key] });
  const locked = () => pub.readContract({ ...original, functionName: "isLocked" });
  const address = () => pub.readContract({ ...original, functionName: "ownerOf" });
  const actor = page.getByLabel("Local test wallet");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const viewer = "/machines?id=3435";
  const action = "/action/" + key;
  const confirmed = page.getByRole("status").filter({ hasText: "Transaction confirmed." });
  const switchTo = async (who: Address) => {
    await actor.selectOption(who);
    await expect(actor).toHaveValue(who);
  };
  async function confirm() {
    const head = await pub.getBlockNumber();
    await button("Review").click();
    await expect(button("Confirm")).toBeEnabled();
    expect(await pub.getBlockNumber()).toBe(head);
    await button("Confirm").click();
    await expect(confirmed).toBeVisible();
    expect(await pub.getBlockNumber()).toBe(head + 1n);
  }
  const frame = await pub.getBlock({ blockNumber: 26679318n });
  const open = page.getByRole("link", { name: /Open Action with this frame/ });
  const input = page.getByLabel(/Your choice · frameHash/);
  const selectFrame = async () => {
    await button("Block 26679318").click({ timeout: 120000 });
    await expect(page.getByText(frame.hash, { exact: true })).toBeVisible();
    await expect(page.getByAltText("Machine #3435 at block 26679318")).toBeVisible();
    await open.click();
    await expect(page.getByText("Local ABI", { exact: true })).toBeVisible();
  };
  // After a slow render or a browser interruption, only resume against the exact settled fixture.
  const claimsOnly = process.env.MACHINE_CLAIMS_ONLY === "1";
  if (claimsOnly) {
    info.annotations.push({ type: "scope", description: "Resume at post-settlement claims" });
    expect(await pub.getBlockNumber()).toBe(26679338n);
    expect(await address()).toBe(m.target);
    expect(await credit(a)).toBe(parseEther("0.05"));
    expect(await credit(collector)).toBe(parseEther("0.03"));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(viewer);
    await switchTo(b);
  } else {
    expect(await pub.getBlockNumber()).toBe(26679333n);
    expect(await address()).toBe(m.target);
    expect(await balance(collector)).toBe(1n);
    expect(await credit(collector)).toBe(0n);
    expect(await locked()).toBe(false);
    await page.goto(viewer);
    await expect(actor).toHaveValue(a);
    await selectFrame();
    const link = new URL(page.url());
    await button("Buy and use").click();
    await expect(input).toHaveValue(frame.hash);
    for (const field of ["chain", "market", "action"]) {
      const bad = new URL(link);
      bad.searchParams.set(field, "1");
      await page.goto(bad.href);
      await button("Buy and use").click();
      await expect(input).toHaveValue("");
    }
    expect(await pub.getBlockNumber()).toBe(26679333n);
    await page.goto(action);
    await button("Buy and hold").click();
    await confirm();
    expect(await credit(collector)).toBe(parseEther("0.03"));
    expect(await balance(a)).toBe(1n);
    // Move private chain time past a month. No Action expiry and no automatic settlement.
    await pub.request({ method: "evm_increaseTime" as never, params: [31 * 86400] as never });
    await pub.request({ method: "evm_mine" as never });
    const after = await pub.getBlock();
    expect(after.timestamp - frame.timestamp).toBeGreaterThan(30n * 86400n);
    expect(await locked()).toBe(false);
    expect(await pub.readContract({ ...market, functionName: "live", args: [key] })).toBe(true);
    await switchTo(b);
    await button("Make offer").click();
    await page.getByLabel("Price per unit (ETH)").fill("0.05");
    await confirm();
    await switchTo(a);
    await button("Accept offer").click();
    await confirm();
    expect(await balance(a)).toBe(0n);
    expect(await balance(b)).toBe(1n);
    expect(await credit(a)).toBe(parseEther("0.05"));
    await page.setViewportSize({ width: 390, height: 844 });
    await switchTo(b);
    await page.goto(viewer);
    await selectFrame();
    await button("Use Action").click();
    await expect(input).toHaveValue(frame.hash);
    await confirm();
  }
  expect(await locked()).toBe(true);
  expect(await pub.readContract({ ...original, functionName: "lockBlockHash" })).toBe(frame.hash);
  expect(await pub.readContract({ ...original, functionName: "lockBlockNumber" })).toBe(26679318n);
  expect(await pub.readContract({ ...wrapper, functionName: "settler" })).toBe(b);
  expect(await balance(b)).toBe(0n);
  expect(await edition(m.target)).toBe(1n);
  if (!claimsOnly)
    await page
      .getByRole("link", { name: /Machine #3435/i })
      .first()
      .click();
  await expect(page.getByAltText("Machine #3435 at block 26679318")).toBeVisible({ timeout: 90000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await button("Claim first edition").click();
  await expect(confirmed).toBeVisible();
  expect(await edition(b)).toBe(1n);
  await switchTo(collector);
  await button("Claim original").click();
  await expect(confirmed).toBeVisible();
  expect(await address()).toBe(collector);
  await switchTo(a);
  const before = await pub.getBalance({ address: a });
  await button("Mint one edition").click();
  await expect(confirmed).toBeVisible();
  const inclusion = await pub.getBlock();
  const receipt = await pub.getTransactionReceipt({ hash: inclusion.transactions[0]! });
  const cost = inclusion.baseFeePerGas! * 40000n;
  expect(cost).toBeGreaterThan(0n);
  expect(await pub.getBalance({ address: a })).toBe(
    before - cost - receipt.gasUsed * receipt.effectiveGasPrice,
  );
  expect(await credit(b)).toBe(cost);
  expect(await pub.readContract({ ...wrapper, functionName: "income" })).toBe(cost);
  expect(await edition(a)).toBe(1n);
  expect(await edition(m.target)).toBe(0n);
  expect(await pub.getBalance({ address: m.target })).toBe(0n);
  expect(await pub.getBalance({ address: fixture.payments })).toBe(parseEther("0.08") + cost);
  expect(await pub.readContract({ ...original, functionName: "isLocked", args: [3438n] })).toBe(false);
  console.log(
    "Locked",
    frame.hash,
    "Mint block",
    inclusion.number,
    "Base fee",
    inclusion.baseFeePerGas,
    "Credit",
    cost,
  );
});
