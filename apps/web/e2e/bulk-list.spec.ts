import { test, expect, type Page } from "@playwright/test";
import { injectWallet } from "./wallet";
import { ACC, D, collections, mint, positionsOf, ownerOf, waitFor, connect, mineBlocks, listFixed, eth, setApprovalForAll, isApprovedForAll } from "./helpers";

const lower = (a?: string) => (a ?? "").toLowerCase();
const prompts = (page: Page) => page.evaluate(() => (window as unknown as { __walletPrompts: number }).__walletPrompts);

async function bulkList(page: Page, ids: bigint[]) {
  await page.goto("/sell");
  await connect(page);
  await page.locator("button", { hasText: `#${ids[0]}` }).first().click();
  await page.getByRole("button", { name: "List several" }).click();
  for (const id of ids.slice(1)) await page.locator("button", { hasText: `#${id}` }).first().click();
  await page.getByLabel("Price in ETH").first().fill("0.75");
  const list = page.getByRole("button", { name: `List ${ids.length} NFTs`, exact: true });
  await expect(list).toBeEnabled({ timeout: 20_000 });
  await list.click();
}

async function expectAllLive(ids: bigint[], nft: string) {
  const pos = await waitFor(
    // Anvil mines only on transactions; a block keeps the indexer from stalling between polls.
    async () => (await mineBlocks(1), positionsOf(ACC.me)),
    (p) => ids.every((id) => p.listings.some((l) => l.tokenId === id.toString() && lower(l.nft) === lower(nft) && l.status === "live")),
    240,
  );
  for (const id of ids) {
    const l = pos.listings.find((x) => x.tokenId === id.toString() && lower(x.nft) === lower(nft) && x.status === "live")!;
    expect(lower(await ownerOf(nft as `0x${string}`, id))).toBe(lower(l.address));
  }
}

// Activation moves each token in with the seller's approval to ExchangeAction (D513), so a
// listing is one createAndActivate and many are one createAndActivateMany.
async function revoke(nft: `0x${string}`) {
  if (await isApprovedForAll(nft, ACC.me, D.exchange!)) await setApprovalForAll(ACC.me, nft, D.exchange!, false);
}

test("a batching wallet approves and lists 10 NFTs in one confirmation", async ({ page }) => {
  test.setTimeout(240_000);
  const c = await collections();
  const ids: bigint[] = [];
  for (let i = 0; i < 10; i++) ids.push(await mint(c.driftlines, ACC.me));
  await revoke(c.driftlines);
  await injectWallet(page, undefined, undefined, { atomic: true });
  await bulkList(page, ids);
  await expect(page.getByText("2 wallet confirmations, or 1 if your wallet batches them", { exact: false })).toBeVisible();
  await expectAllLive(ids, c.driftlines);
  expect(await prompts(page)).toBe(1);
});

test("a wallet without batching approves, then lists 2 NFTs in one transaction", async ({ page }) => {
  test.setTimeout(240_000);
  const c = await collections();
  const ids = [await mint(c.driftlines, ACC.me), await mint(c.driftlines, ACC.me)];
  await revoke(c.driftlines);
  await injectWallet(page);
  await bulkList(page, ids);
  await expectAllLive(ids, c.driftlines);
  expect(await prompts(page)).toBe(2);
  expect(await isApprovedForAll(c.driftlines, ACC.me, D.exchange!)).toBe(true);
});

test("once approved, a single listing is one transaction", async ({ page }) => {
  test.setTimeout(240_000);
  const c = await collections();
  const id = await mint(c.driftlines, ACC.me);
  if (!(await isApprovedForAll(c.driftlines, ACC.me, D.exchange!))) await setApprovalForAll(ACC.me, c.driftlines, D.exchange!, true);
  await injectWallet(page);
  await page.goto("/sell");
  await connect(page);
  await page.locator("button", { hasText: `#${id}` }).first().click();
  await page.getByLabel("Price in ETH").first().fill("0.5");
  await expect(page.getByText("1 wallet confirmation.", { exact: false })).toBeVisible();
  const list = page.getByRole("button", { name: `List #${id}`, exact: true });
  await expect(list).toBeEnabled({ timeout: 20_000 });
  await list.click();
  await expectAllLive([id], c.driftlines);
  expect(await prompts(page)).toBe(1);
});

test("a deposited but unactivated listing is pending, not live, and activates from Positions", async ({ page }) => {
  const c = await collections();
  const id = await mint(c.driftlines, ACC.me);
  const order = await listFixed(ACC.me, c.driftlines, id, eth("1"), 10000, false);
  const status = async () => (await positionsOf(ACC.me)).listings.find((l) => lower(l.address) === lower(order))?.status;
  // Wait for the indexer to see the deposit, then the order must still not be live.
  expect(await waitFor(async () => (await mineBlocks(1), status()), (x) => x !== undefined && x !== "awaiting_nft", 120)).toBe("pending");

  await injectWallet(page);
  await page.goto("/positions");
  await connect(page);
  const row = page.locator("div", { hasText: `#${id}` }).filter({ has: page.getByRole("button", { name: "Activate", exact: true }) }).last();
  await row.getByRole("button", { name: "Activate", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Activate", exact: true }).click();
  await waitFor(async () => (await mineBlocks(1), status()), (s) => s === "live", 120);
  expect(await prompts(page)).toBe(1);
});
