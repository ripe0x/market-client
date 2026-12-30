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
    await page.getByText("Receipt details", { exact: true }).click();
    await expect(page.getByText(new RegExp("Holder at use .*" + holder, "i"))).toBeVisible();
    const source = page.locator("main a").filter({ hasText: "Action #" });
    expect(await source.getAttribute("href")).toMatch(prefix ? /^\/1\.1\.0\/action\// : /^\/1\.0\.0\/action\//);
    await fit(page);
  }
});

test("Sepolia 1.1.0 · named Action terms and fees", async ({ page }) => {
  await page.goto("/actions");
  await expect(page.getByLabel("Include past Actions")).not.toBeChecked();
  await page.getByLabel("Include past Actions").check();
  await expect(page.getByText("Paint the canvas — 10 units").first()).toBeVisible();
  await page.locator('main a[href="' + timed + '"]').first().click();
  await page.getByText("Technical details").click();
  await expect(page.getByText(/Holder chooses 0 .*16777215/)).toBeVisible();
  await expect(page.getByText("Text by issuer", { exact: false })).toBeVisible();
  await fit(page);
  await page.goto("/1.0.0/actions?name=paint");
  await expect(page.getByText("Name search is unavailable here")).toBeVisible();
  await page.goto("/");
  if (page.viewportSize()!.width <= 767) await page.getByRole("button", { name: "Search", exact: true }).click();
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
  // This seller has live listings. Accounts without live positions hide zero totals.
  await page.goto("/1.1.0/a/0x1018163E93D535284257CDE75500F0f43F0dC59F");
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
  await page.locator("summary").filter({ hasText: "Technical details" }).first().click();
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

test("Sepolia 1.1.0 · search by name, discovery and account activity", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(/Indexed through block/)).toBeVisible();
  await expect(page.getByLabel("Sort listings")).toContainText("Newest listings");
  await page.goto("/1.0.0/actions?name=paint");
  await expect(page.getByText("Name search is unavailable here")).toBeVisible();
  await page.goto("/");
  if (page.viewportSize()!.width <= 767) await page.getByRole("button", { name: "Search", exact: true }).click();
  const search = page.getByRole("searchbox");
  await search.fill("paint THE canvas");
  await search.press("Enter");
  await expect(page.getByText("Paint the canvas — 10 units").first()).toBeVisible();
  await expect(page.getByText("One timed color change")).toHaveCount(0);
  await expect(page.getByLabel("Include past Actions")).toBeChecked();
  await page.getByLabel("Include past Actions").uncheck();
  await expect(page.getByText(/No live Actions/)).toBeVisible();
  if (page.viewportSize()!.width <= 767) await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("link", { name: "Collections" }).click();
  await expect(page.getByText(/\d+ listed/).first()).toBeVisible();
  await fit(page);
  await page.goto("/1.1.0/a/" + account);
  await expect(page.locator("article").first()).toBeVisible();
  await page.locator("article summary").first().click();
  await expect(page.locator('article a[href^="https://evm.now/tx/"]').first()).toBeVisible();
  await fit(page);
});

const repaint = "/1.1.0/action/1280118056464565035121252351041889678883632428089";
test("Sepolia 1.1.0 · listings show NFT images and keep other Actions text-only", async ({ page }) => {
  await page.goto("/1.1.0");
  const action = page.locator('main a[href="' + repaint + '"]');
  const nft = page.locator('main a[href^="/1.1.0/action/"]').filter({ hasText: /Market Print #1/ }).first();
  for (const view of ["Table", "Grid"]) {
    await page.getByRole("button", { name: view, exact: true }).click();
    await expect(action).toContainText("Repaint the shared canvas");
    await expect(action).toContainText("0.0006 ETH");
    await expect(nft.locator("img")).toBeVisible();
    await expect(page.locator('main img[alt="Action artwork"]')).toHaveCount(0);
    await expect(action.locator("img")).toHaveCount(0);
    await fit(page);
  }
  await action.click();
  await expect(page.getByRole("img", { name: "Action artwork" })).toBeVisible();
});

const gateway = "https://gateway.tenderly.co/public/sepolia";
const backup = "https://ethereum-sepolia-rpc.publicnode.com/";
const limited = { status: 429, headers: { "access-control-allow-origin": "*" }, body: "rate limit exceeded" };

test("Sepolia 1.1.0 · throttled Action shows indexed terms without trade controls", async ({ page }) => {
  const requests: string[] = [];
  for (const url of [gateway, backup]) {
    await page.route(url, route => {
      requests.push(route.request().url());
      return route.fulfill(limited);
    });
  }
  await page.goto(repaint);
  await expect(page.getByRole("heading", { name: "Repaint the shared canvas" })).toBeVisible();
  await expect(page.getByText(/Read only · Indexed through block/)).toBeVisible();
  await expect(page.getByText("0.0006 ETH", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry now" })).toBeEnabled();
  await expect(page.locator("main")).not.toContainText(/viem@|Request body|gateway.tenderly|Action unavailable/);
  await expect(page.getByRole("button", { name: /Buy and use|Connect wallet/ })).toHaveCount(0);
  expect(requests).toEqual([gateway, backup]);
  await fit(page);
});

test("Sepolia 1.1.0 · Named Action recovers after throttling without a reload", async ({ page }) => {
  await page.route(gateway, route => route.fulfill(limited));
  await page.route(backup, route => route.abort("connectionfailed"), { times: 1 });
  await page.goto(repaint);
  await page.getByRole("button", { name: "Retry now" }).click();
  await expect(page.getByText("0.0006 ETH", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect wallet", exact: true })).toBeVisible();
  await expect(page.getByText(/Read only · Indexed through block/)).toHaveCount(0);
  await fit(page);
});

test("Sepolia 1.1.0 · Named Action works through PublicNode when Tenderly is busy", async ({ page }) => {
  let attempts = 0;
  const methods: string[] = [];
  await page.route(gateway, route => {
    attempts++;
    return route.fulfill(limited);
  });
  page.on("request", request => {
    if (request.url() === backup && request.method() === "POST")
      for (const call of [request.postDataJSON()].flat()) methods.push(call.method);
  });
  await page.goto(repaint);
  await expect(page.getByText("0.0006 ETH", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Repaint the shared canvas" })).toBeVisible();
  await expect(page.getByText(/Trading is paused|Action unavailable/)).toHaveCount(0);
  await expect(page.getByText("0.0001 ETH to buy + 0.0005 ETH to use per unit")).toBeVisible();
  await expect(page.getByLabel("Solidity declaration (optional)")).toBeHidden();
  const activity = page.locator("main details").filter({ has: page.locator("summary", { hasText: /^Activity$/ }) });
  await expect(activity).not.toHaveAttribute("open");
  await activity.locator("summary").first().click();
  await expect(activity.getByText(/Listing set/).first()).toBeVisible();
  expect(attempts).toBe(1);
  expect(methods[0]).toBe("eth_chainId");
  expect(methods).toEqual(expect.arrayContaining(["eth_getCode", "eth_call", "eth_blockNumber"]));
  await fit(page);
});
