import { expect, test } from "@playwright/test";
import sepolia from "../public/docs/sepolia.json" with { type: "json" };

test.skip(process.env.SEPOLIA_READ_UI !== "1", "Needs the Sepolia marketplace and a synced index");

test("Sepolia discovery, Action art, and market history", async ({ page }) => {
  await page.goto("/actions");
  const search = page.getByRole("searchbox");
  await expect(search).toHaveCSS("font-size", "15px");
  await expect(page.locator("header").getByText("Sepolia", { exact: true })).toHaveCSS("position", "absolute");
  await expect(page.getByLabel("Action status")).toHaveValue("all");
  await expect(page.getByText("Indexed through", { exact: false })).toBeVisible();
  const total = await page.locator('main a[href^="/action/"]').count();
  expect(total).toBeGreaterThan(0);
  await page.getByLabel("Action status").selectOption("live");
  await expect(page.locator("main").getByText("Spent", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Indexed through", { exact: false })).toBeVisible();
  await search.fill("invalid");
  await search.press("Enter");
  await expect(page.locator("#search-error")).toBeVisible();
  const id = BigInt(sepolia.contracts.Income.address);
  await search.fill(String(id));
  await page.getByRole("button", { name: "Find", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Income", exact: true })).toBeVisible();
  const img = page.getByRole("img", { name: "Action artwork" });
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => {
    if (!el.naturalWidth || !el.clientHeight) return false;
    const expected = el.clientWidth * el.naturalHeight / el.naturalWidth;
    return Math.abs(el.clientHeight - expected) < 3 && el.parentElement?.clientHeight === el.clientHeight;
  })).toBe(true);
  await page.getByRole("link", { name: "Activity", exact: true }).click();
  await expect(page.getByText(/Showing .* events across/)).toBeVisible();
  const txs = page.locator('main a[href^="https://evm.now/tx/"]');
  const count = await txs.count();
  const more = page.getByRole("button", { name: "Load more" });
  await more.click();
  await expect.poll(() => txs.count()).toBeGreaterThan(count);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});
