// Fixed-price purchases (owned-order model, D514) driven through the UI: issue, exercise, cancel,
// finalize expiry and payment-credit release. A purchase IS an order (kind "covered"); its backing
// account == the order address == the Actions-token id, and it is owned through that token.
// Issuance is the shared escrow flow (approve the action, then create — which escrows the NFT and
// activates in one call). Lifecycle actions live on /purchases/<account>. Setup for the terminal
// tests seeds the purchase on chain with the real tx builders, then every asserted action runs
// through the app.
import { test, expect } from "@playwright/test";
import { readOrder, orderAbi, OrderState } from "@market/protocol";
import { injectWallet } from "./wallet";
import { ACC, D, pub, collections, mint, ownerOf, waitFor, connect, eth, issueCovered, warpPast, blockTime } from "./helpers";

const lower = (a?: string) => (a ?? "").toLowerCase();
const info = (account: `0x${string}`) => readOrder(pub, D, account);

test("issue a purchase, exercise it to a chosen recipient, and release the proceeds", async ({ page }) => {
  const c = await collections();
  const id = await mint(c.meridian, ACC.me);
  await waitFor(() => ownerOf(c.meridian, id), (o) => lower(o) === lower(ACC.me));

  await injectWallet(page);
  await page.goto("/purchases/new");
  await connect(page);

  // Issue through the form: approve CoveredNFTPurchase, then create (escrows the NFT and activates
  // in one call). Default deadline (now + 7d) and default max royalty (10%) exceed Meridian's 2.5%,
  // so exercise is never blocked.
  await page.getByLabel("nft collection address").fill(c.meridian);
  await page.getByLabel("nft token id").fill(id.toString());
  await page.getByLabel("Price in eth").fill("0.5");
  await page.getByRole("button", { name: "Create purchase" }).click();

  // On creation the view navigates to the purchase's own page.
  await page.waitForURL(/\/purchases\/0x[0-9a-fA-F]{40}/, { timeout: 60_000 });
  const account = new URL(page.url()).pathname.split("/purchases/")[1] as `0x${string}`;
  await waitFor(() => info(account).then((i) => i.state), (s) => s === OrderState.Live);

  // Exercise: pay the fixed price, deliver the NFT to account 2 (an explicit recipient, not owner).
  await page.getByLabel("NFT recipient", { exact: true }).fill(ACC.other);
  await page.getByRole("button", { name: /^Exercise for [\d.]+ ETH$/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Exercise for [\d.]+ ETH$/ }).click();

  await waitFor(() => ownerOf(c.meridian, id), (o) => lower(o) === lower(ACC.other));
  expect(lower(await ownerOf(c.meridian, id))).toBe(lower(ACC.other));

  // Exercise proceeds are held as a reserved credit for the issuer. Covered exercise credits BOTH
  // the proceeds (price − royalty) to the issuer and the royalty to the collection's receiver, so
  // there are two beneficiaries. Assert the proceeds credit, release it, and check the issuer's own
  // credit clears and the total drops by that amount (the royalty credit legitimately remains).
  const creditOf = (who: `0x${string}`) =>
    pub.readContract({ address: account, abi: orderAbi, functionName: "creditOf", args: [who] }) as Promise<bigint>;
  const proceeds = await waitFor(() => creditOf(ACC.me), (v) => v > 0n);
  const before = await info(account).then((i) => i.totalCredits);
  expect(before).toBeGreaterThanOrEqual(proceeds);

  // Release the issuer's proceeds credit; its reserved credit clears on chain.
  await page.getByLabel("Beneficiary", { exact: true }).fill(ACC.me);
  await page.getByRole("button", { name: "Release to beneficiary" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Release payment" }).click();

  await waitFor(() => creditOf(ACC.me), (v) => v === 0n);
  expect(await creditOf(ACC.me)).toBe(0n);
  expect(await info(account).then((i) => i.totalCredits)).toBe(before - proceeds);
});

test("cancel a held purchase; the NFT returns to the issuer", async ({ page }) => {
  const c = await collections();
  const id = await mint(c.meridian, ACC.me);
  await waitFor(() => ownerOf(c.meridian, id), (o) => lower(o) === lower(ACC.me));
  const account = await issueCovered(ACC.me, c.meridian, id, eth("0.5"));
  await waitFor(() => info(account).then((i) => i.state), (s) => s === OrderState.Live);

  await injectWallet(page);
  await page.goto(`/purchases/${account}`);
  await connect(page);

  // The owner cancels; cancel ends the order and the bundled release returns the NFT to the issuer.
  await page.getByLabel(/I give up this purchase/).check();
  await page.getByRole("button", { name: "Cancel the purchase" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel the purchase" }).click();
  await waitFor(() => info(account).then((i) => i.state), (s) => s === OrderState.Canceled);
  await waitFor(() => ownerOf(c.meridian, id), (o) => lower(o) === lower(ACC.me));
  expect(lower(await ownerOf(c.meridian, id))).toBe(lower(ACC.me));
});

test("finalize an expired purchase, then the issuer recovers the NFT", async ({ page }) => {
  const c = await collections();
  const id = await mint(c.meridian, ACC.me);
  await waitFor(() => ownerOf(c.meridian, id), (o) => lower(o) === lower(ACC.me));
  const t = await blockTime();
  const account = await issueCovered(ACC.me, c.meridian, id, eth("0.5"), { deadline: t + 300n });
  await warpPast(t + 300n); // real chain clock past the deadline (serial e2e owns the clock)

  await injectWallet(page);
  await page.goto(`/purchases/${account}`);
  await connect(page);

  // Anyone may finalize a passed deadline; it moves the live purchase to Expired.
  await page.getByRole("button", { name: "Finalize expiry" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Finalize expiry" }).click();
  await waitFor(() => info(account).then((i) => i.state), (s) => s === OrderState.Expired);

  await page.getByRole("button", { name: "Recover the NFT" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Recover the NFT" }).click();
  await waitFor(() => ownerOf(c.meridian, id), (o) => lower(o) === lower(ACC.me));
  expect(lower(await ownerOf(c.meridian, id))).toBe(lower(ACC.me));
});
