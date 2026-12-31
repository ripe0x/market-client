import { expect, test } from "@playwright/test";
import sepolia from "../public/docs/sepolia.json" with { type: "json" };

test.skip(process.env.SEPOLIA_READ_UI !== "1", "Needs the Sepolia marketplace and a synced index");

test("listings recover from a hung index request and keep the last snapshot on refresh failure", async ({ page }) => {
  const listings = /\/v1\?.*\blisted=1\b/;
  const alert = page.getByRole("alert").filter({ hasText: "Market data" });
  const snapshot = page.getByText(/Indexed through block \d+/);
  // Hold the connection open until the client cancels. All successful reads use the live index.
  await page.route(listings, () => {});
  await page.goto("/");
  await expect(alert).toContainText("temporarily unavailable", { timeout: 18_000 });
  await expect(page.getByText("No open listings.")).toHaveCount(0);
  await page.unroute(listings);
  // The listings poll must recover without reloading the page or pressing Retry.
  await expect(snapshot).toBeVisible();
  await expect(alert).toHaveCount(0);
  const previous = await snapshot.innerText();
  await page.route(listings, (route) => route.abort("connectionfailed"));
  await expect(page.getByRole("alert").filter({ hasText: "last successful update" })).toBeVisible();
  await expect(snapshot).toHaveText(previous);
  await page.unroute(listings);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "last successful update" })).toHaveCount(0);
  await expect(snapshot).toBeVisible();
});

test("Sepolia discovery, Action art, and market history", async ({ page }) => {
  await page.goto("/1.0.0/actions");
  if (page.viewportSize()!.width <= 767) await page.getByRole("button", { name: "Search", exact: true }).click();
  const search = page.getByRole("searchbox");
  await expect(search).toHaveCSS("font-size", "15px");
  await expect(page.locator("header").getByText("Sepolia 1.0.0", { exact: true })).toHaveCSS("position", "absolute");
  await expect(page.getByLabel("Include past Actions")).not.toBeChecked();
  await page.getByLabel("Include past Actions").check();
  await expect(page.getByText("Indexed through", { exact: false })).toBeVisible();
  const total = await page.locator('main a[href^="/1.0.0/action/"]').count();
  expect(total).toBeGreaterThan(0);
  await page.getByLabel("Include past Actions").uncheck();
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
  if (page.viewportSize()!.width <= 767) await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("link", { name: "Activity", exact: true }).click();
  await expect(page.locator("main article").first()).toBeVisible();
  const txs = page.locator('main a[href^="https://evm.now/tx/"]');
  const count = await txs.count();
  const more = page.getByRole("button", { name: "Load more" });
  await more.click();
  await expect.poll(() => txs.count()).toBeGreaterThan(count);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});
