import { test, expect } from "@playwright/test";
import { injectWallet } from "./wallet";
import {
  ACC, collections, mint, listFixed, getToken, ownerOf, waitFor, connect, eth, balance,
  buyActionsToken, buyAndClaim, actionsOwnerOf, royaltyAt, waitIndexer, mineBlocks,
} from "./helpers";

// D516: buying a listing buys its order's Actions token; its owner claims the NFT.
const lower = (a: string) => a.toLowerCase();

test.describe("listing order's Actions token", () => {
  test("buy only the Actions token, then claim the NFT", async ({ page }) => {
    const c = await collections();
    const id = await mint(c.driftlines, ACC.other);
    const order = await listFixed(ACC.other, c.driftlines, id, eth("1"));
    await waitFor(() => getToken(c.driftlines, id), (t) => t.listing?.status === "live");
    const seller0 = await balance(ACC.other);
    const royalty = await royaltyAt(c.driftlines, id, eth("1"));

    await injectWallet(page);
    await page.goto(`/c/${c.driftlines}/${id}`);
    await connect(page);
    await page.getByRole("button", { name: "Buy the listing's Actions token only" }).click();

    await waitFor(() => actionsOwnerOf(order), (o) => lower(o) === lower(ACC.me));
    expect(lower(await ownerOf(c.driftlines, id))).toBe(lower(order)); // the NFT stays in the order
    // 1 ETH: 1% fee and the collection's royalty; the rest to the seller.
    expect((await balance(ACC.other)) - seller0).toBe(eth("1") - eth("0.01") - royalty);

    await mineBlocks();
    await waitIndexer();
    await waitFor(() => getToken(c.driftlines, id), (t) => t.listing?.status === "not_for_sale");
    await page.reload();
    await connect(page);
    await expect(page.getByText("You own this listing's Actions token", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: `Claim #${id}` }).click();

    await waitFor(() => ownerOf(c.driftlines, id), (o) => lower(o) === lower(ACC.me));
    expect(lower(await ownerOf(c.driftlines, id))).toBe(lower(ACC.me));
  });

  test("resell the listing's Actions token at your own price", async ({ page }) => {
    const c = await collections();
    const id = await mint(c.driftlines, ACC.other);
    const order = await listFixed(ACC.other, c.driftlines, id, eth("1"));
    await buyActionsToken(ACC.me, order, eth("1"));
    await waitFor(() => getToken(c.driftlines, id), (t) => t.listing?.status === "not_for_sale");

    await injectWallet(page);
    await page.goto(`/c/${c.driftlines}/${id}`);
    await connect(page);
    await page.getByLabel("Asking price in ETH").fill("2");
    await page.getByRole("button", { name: /Sell the listing's Actions token for 2/ }).click();
    await waitFor(() => getToken(c.driftlines, id), (t) => t.listing?.status === "live");

    const me0 = await balance(ACC.me);
    const royalty = await royaltyAt(c.driftlines, id, eth("2"));
    await buyAndClaim(ACC.other, order, eth("2"));
    expect(lower(await ownerOf(c.driftlines, id))).toBe(lower(ACC.other));
    expect((await balance(ACC.me)) - me0).toBe(eth("2") - eth("0.02") - royalty);
  });
});
