import { expect, test, type Page } from "@playwright/test";
import current from "../public/docs/sepolia-1.1.0.json" with { type: "json" };

test.skip(process.env.SEPOLIA_110_READ !== "1", "Needs the indexed Sepolia 1.1.0 deployment");

const account = "0x58aC46733057196f6758b79460b794e842E9e750";
const originalHolder = "0xa54B878fa9af74C979DADfa608893B95A797254d";
const receipt = "/receipt/" + (1n << 160n);
const timed = "/1.1.0/action/547595473289604512460498673062627733243937332463";
async function fit(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test("Sepolia 1.1.0 · identical IDs open distinct records", async ({ page }) => {
  for (const [prefix, holder] of [["", originalHolder], ["/1.1.0", account]] as const) {
    await page.goto(prefix + receipt);
    await expect(page.getByText(new RegExp("Holder at use .*" + holder, "i"))).toBeVisible();
    const source = page.locator("main a").filter({ hasText: "Action #" });
    expect(await source.getAttribute("href")).toMatch(prefix ? /^\/1\.1\.0\/action\// : /^\/1\.0\.0\/action\//);
    await fit(page);
  }
});

test("Sepolia 1.1.0 · named Action terms and fees", async ({ page }) => {
  await page.goto("/actions");
  await expect(page.getByText("Paint the canvas — 10 units").first()).toBeVisible();
  await page.locator('main a[href="' + timed + '"]').first().click();
  await expect(page.getByText(/Holder chooses 0 .*16777215/)).toBeVisible();
  await expect(page.getByText("Text by issuer", { exact: false })).toBeVisible();
  await fit(page);
  const search = page.getByRole("searchbox");
  await search.fill(String(BigInt(current.contracts.Income.address)));
  await search.press("Enter");
  await expect(page.getByText("Available fees")).toBeVisible();
  await expect(page.getByText("1%", { exact: true }).first()).toBeVisible();
  await fit(page);
  await page.getByRole("link", { name: "Rate ↗" }).click();
  await expect(page.getByText(/Existing units keep/)).toBeVisible();
  await expect(page.getByText("1%", { exact: true }).first()).toBeVisible();
  await fit(page);
});

test("Sepolia 1.1.0 · account totals and offer filter", async ({ page }) => {
  await page.goto("/1.1.0/a/" + account);
  const offers = page.getByRole("button", { name: /In offers/ });
  await expect(offers).toBeEnabled();
  await expect(offers).toContainText("ETH");
  await offers.click();
  await expect(offers).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/Indexed through block/)).toBeVisible();
  await fit(page);
});

test("Sepolia 1.1.0 · named drafts and explicit function declarations", async ({ page }) => {
  await page.goto("/1.1.0/create");
  await page.getByLabel("Action name").fill("A color change");
  await page.getByLabel("Description").fill("Set a color once.");
  await expect(page.getByText("A color change", { exact: true })).toBeVisible();
  await fit(page);
  await page.goto(timed);
  await page.locator("summary").filter({ hasText: "declaration" }).first().click();
  const input = page.getByLabel("Solidity declaration (optional)");
  await input.fill("function paint(uint256 rgb)");
  await expect(page.getByText(/Verify that the function is payable/)).toBeVisible();
  await input.fill("function paint(uint256 rgb) payable");
  await expect(page.getByText("Entered declaration", { exact: true })).toBeVisible();
  await expect(page.getByText("paint", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Holder chooses 0 .*16777215/)).toBeVisible();
  await input.fill("function unrelated(uint256 rgb) payable");
  await expect(page.getByText("Entered declaration", { exact: true })).toHaveCount(0);
  await page.goto("/1.0.0/create");
  await expect(page.getByLabel("Initial holder")).toBeVisible();
  await expect(page.getByLabel("Action name")).toHaveCount(0);
});
