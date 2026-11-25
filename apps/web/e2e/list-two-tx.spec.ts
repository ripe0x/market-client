import { test, expect, type Page } from "@playwright/test";
import { injectWallet } from "./wallet";
import { ACC, D, collections, mint, positionsOf, ownerOf, waitFor, connect, warpPast, blockTime, mineBlocks, pub, wallet, chain, eth } from "./helpers";
import { tx, randomSalt, fixedSchedule, predictOrderAddress } from "@market/protocol";

const lower = (a?: string) => (a ?? "").toLowerCase();
const prompts = (page: Page) => page.evaluate(() => (window as unknown as { __walletPrompts: number }).__walletPrompts);

async function startListing(page: Page, id: bigint) {
  await page.goto("/sell");
  await connect(page);
  await page.locator("button", { hasText: `#${id}` }).first().click();
  await page.getByLabel("Price in ETH").first().fill("1.5");
  await expect(page.getByText("2 wallet confirmations, or one if your wallet batches them.", { exact: false })).toBeVisible();
  const list = page.getByRole("button", { name: `List #${id}`, exact: true });
  await expect(list).toBeEnabled({ timeout: 20_000 });
  await list.click();
}

test("a listing takes two wallet confirmations and goes live", async ({ page }) => {
  const c = await collections();
  const id = await mint(c.driftlines, ACC.me);
  await injectWallet(page);
  await startListing(page, id);

  const pos = await waitFor(() => positionsOf(ACC.me), (p) => p.listings.some((l) => l.tokenId === id.toString() && lower(l.nft) === lower(c.driftlines) && l.status === "live"));
  const listing = pos.listings.find((l) => l.tokenId === id.toString() && lower(l.nft) === lower(c.driftlines))!;
  expect(lower(await ownerOf(c.driftlines, id))).toBe(lower(listing.address));
  expect(await prompts(page)).toBe(2);
});

test("stopped after the first transaction, a cleared browser can still finish the listing", async ({ page }) => {
  const c = await collections();
  const id = await mint(c.driftlines, ACC.me);
  await injectWallet(page, undefined, undefined, { rejectAt: 2 });
  await startListing(page, id);
  const order = await waitFor(() => ownerOf(c.driftlines, id), (o) => lower(o) !== lower(ACC.me));
  expect(await pub.getCode({ address: order })).toBeUndefined();

  await page.evaluate(() => localStorage.clear());
  await page.context().clearCookies();
  const fresh = await page.context().newPage();
  await injectWallet(fresh);
  await fresh.goto("/sell");
  await connect(fresh);
  const note = fresh.locator("div, p", { hasText: `#${id} is in its listing` }).last();
  await expect(note).toBeVisible({ timeout: 30_000 });
  await note.getByRole("button", { name: "Finish listing" }).click();
  await fresh.getByRole("dialog").getByRole("button", { name: "Finish listing" }).click();

  await waitFor(() => positionsOf(ACC.me), (p) => p.listings.some((l) => lower(l.address) === lower(order) && l.status === "live"));
  expect(lower(await ownerOf(c.driftlines, id))).toBe(lower(order));
});

test("stopped after the first transaction and past the deadline, the token is recovered", async ({ page }) => {
  // Pre-send through the same call builder the app uses, with a one-minute deadline, so the chain
  // only moves a minute ahead (other specs default to wall-clock deadlines).
  const c = await collections();
  const id = await mint(c.driftlines, ACC.me);
  const deadline = (await blockTime()) + 60n;
  const spec = tx.saleSpec(D, { issuer: ACC.me, nft: c.driftlines, tokenId: id, schedule: fixedSchedule(eth("1")), proceedsTo: ACC.me, maxRoyaltyBps: 10000, deadline });
  const salt = randomSalt();
  const order = (await predictOrderAddress(pub, D, ACC.me, spec, salt)) as `0x${string}`;
  const hash = await wallet(ACC.me).writeContract({ ...(tx.presendNft(c.driftlines, ACC.me, order, id, spec, salt) as object), account: ACC.me, chain } as never);
  await pub.waitForTransactionReceipt({ hash });
  expect(lower(await ownerOf(c.driftlines, id))).toBe(lower(order));

  await warpPast(deadline);
  await mineBlocks();
  await injectWallet(page);
  await page.goto("/sell");
  await connect(page);
  const note = page.locator("div, p", { hasText: `#${id} is in its listing` }).last();
  await expect(note).toBeVisible({ timeout: 30_000 });
  await note.getByRole("button", { name: new RegExp(`^Recover .*#${id}$`) }).click();
  await page.getByRole("dialog").getByRole("button", { name: new RegExp(`^Recover .*#${id}$`) }).click();

  await waitFor(() => ownerOf(c.driftlines, id), (o) => lower(o) === lower(ACC.me));
  expect(lower(await ownerOf(c.driftlines, id))).toBe(lower(ACC.me));
  expect(await pub.getCode({ address: order })).toBeTruthy();
});
