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
    await page.getByText("Technical details", { exact: true }).click();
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
  await page.locator('main a[href^="' + timed + '"]').first().click();
  await page.getByText("Technical details").click();
  await expect(page.getByText(/Chosen when used, 0 to 16777215/)).toBeVisible();
  await expect(page.getByText("Created by", { exact: false })).toBeVisible();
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
  await expect(page.getByText(/NFTs already in Market keep/)).toBeVisible();
  await expect(page.getByText("1%", { exact: true }).first()).toBeVisible();
  await fit(page);
});

test("Sepolia 1.1.0 · account totals and offer filter", async ({ page }) => {
  // This seller has live listings. Accounts without live positions hide zero totals.
  await page.goto("/1.1.0/a/0x1018163E93D535284257CDE75500F0f43F0dC59F");
  const show = page.getByLabel("Show", { exact: true });
  await expect(page.getByText(/Repaint the shared canvas/).first()).toBeVisible();
  await show.selectOption("offers");
  await expect(page).toHaveURL(/show=offers/);
  await show.selectOption("received");
  await expect(page).toHaveURL(/show=received/);
  await expect(page.getByText(/Indexed through block/)).toHaveCount(0);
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
  await expect(page.getByText(/Chosen when used, 0 to 16777215/)).toBeVisible();
  await input.fill("function unrelated(uint256 rgb) payable");
  await expect(page.getByText("Entered declaration", { exact: true })).toHaveCount(0);
  await page.goto("/1.0.0/create");
  await page.getByLabel("Set up first").check();
  await expect(page.getByLabel("Who gets it?")).toBeVisible();
  await expect(page.getByLabel("Action name")).toHaveCount(0);
});

test("Sepolia 1.1.0 · search by name, discovery and account activity", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(/Indexed through block/)).toHaveCount(0);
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
  await searchAgain(page, "Market Print");
  await expect(page.getByRole("link", { name: /Market Print #1/ }).first()).toBeVisible();
  await searchAgain(page, "#2");
  await expect(page.getByRole("link", { name: /Market Print #2/ }).first()).toBeVisible();
  await page.goto("/1.1.0");
  await page.getByLabel("Show", { exact: true }).selectOption("collections");
  await expect(page.getByText(/\d+ listed/).first()).toBeVisible();
  await fit(page);
  await page.goto("/1.1.0/a/" + account);
  await expect(page.locator("article").first()).toBeVisible();
  await page.locator("article summary").first().click();
  await expect(page.locator('article a[href^="https://evm.now/tx/"]').first()).toBeVisible();
  await fit(page);
});

const repaint = "/1.1.0/action/1280118056464565035121252351041889678883632428089";
test("Sepolia 1.1.0 · only the detail page adds generated artwork to a non-NFT Action", async ({ page }) => {
  await page.goto("/1.1.0");
  const action = page.locator('main a[href^="' + repaint + '"]');
  const nft = page.locator('main a[href^="/1.1.0/action/"]').filter({ hasText: /Market Print #1/ }).first();
  {
    await expect(action).toContainText("Repaint the shared canvas");
    await expect(action).toContainText("0.0006 ETH");
    await expect(nft.locator("img")).toBeVisible();
    await expect(page.locator('main img[alt="Action artwork"]')).toHaveCount(0);
    await expect(action.locator("img")).toHaveCount(0);
    await fit(page);
  }
  await action.click();
  await expect(page.getByRole("button", { name: "Buy and use" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Action artwork" })).toBeVisible();
  const facts = page.locator("main details").filter({ has: page.locator("summary", { hasText: "Contract call" }) });
  await expect(facts.locator("dt").filter({ hasText: /^Supply$/ })).toHaveCSS("font-size", "11px");
  await expect(facts.locator("dd").filter({ hasText: /^(Reusable|Single use)$/ })).toBeVisible();
  await facts.locator("summary").click();
  await expect(facts.locator("dl")).toBeHidden();
  await expect(page.getByRole("button", { name: "Buy unit", exact: true })).toBeVisible();
  await fit(page);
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
  await expect(page.getByText("Prices may be out of date")).toBeVisible();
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
  await expect(page.getByRole("button", { name: "Buy and use", exact: true })).toContainText("0.0006 ETH");
  await expect(page.getByRole("button", { name: "Buy and use", exact: true })).toBeVisible();
  await expect(page.getByText("Prices may be out of date")).toHaveCount(0);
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
  await expect(page.getByRole("button", { name: "Buy and use", exact: true })).toContainText("0.0006 ETH");
  await expect(page.getByRole("heading", { name: "Repaint the shared canvas" })).toBeVisible();
  await expect(page.getByText("paint(rgb)", { exact: true })).toBeVisible();
  await expect(page.getByText("1 unit", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/The network is busy|Action unavailable/)).toHaveCount(0);
  await expect(page.getByText("0.0001 ETH", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("0.0005 ETH per unit", { exact: true }).first()).toBeVisible();
  await expect(page.getByLabel("Solidity declaration (optional)")).toBeHidden();
  const activity = page.locator("main details").filter({ has: page.locator("summary", { hasText: /^Activity$/ }) });
  await expect(activity).not.toHaveAttribute("open");
  await activity.locator("summary").first().click();
  await expect(activity.getByText(/ listed /).first()).toBeVisible();
  expect(attempts).toBe(1);
  expect(methods[0]).toBe("eth_chainId");
  expect(methods).toEqual(expect.arrayContaining(["eth_getCode", "eth_call", "eth_blockNumber"]));
  await fit(page);
});

async function searchAgain(page: Page, query: string) {
  if (!(await page.getByRole("searchbox").isVisible()))
    await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("searchbox").fill(query);
  await page.getByRole("searchbox").press("Enter");
}

test("Sepolia 1.1.0 · browse by total, return, sell and get help", async ({ page }) => {
  await page.goto("/1.1.0");
  await expect(page.getByRole("link", { name: "Create Action" })).toHaveCount(0);
  await page.getByLabel("Sort listings").selectOption("lowest");
  const items = page.locator('main a[href^="/1.1.0/action/"]');
  await expect(items.first()).toContainText("0.0001 ETH");
  await expect(items.last()).toContainText("0.001 ETH");
  await expect.poll(async () => {
    const amounts = (await items.allInnerTexts()).map(v => Number(v.match(/([0-9.]+) ETH/)?.[1]));
    return amounts.length >= 7 && amounts.every((v, i) => !i || v >= amounts[i - 1]!);
  }).toBe(true);
  await fit(page);
  await items.filter({ hasText: "Repaint the shared canvas" }).click();
  await page.getByRole("link", { name: "← Back" }).click();
  await expect(page.getByLabel("Sort listings")).toHaveValue("lowest");
  await page.goto("/1.1.0/sell");
  await page.getByRole("link", { name: "Create an Action" }).click();
  await expect(page.getByLabel("Price per unit (ETH)")).toBeVisible();
  await fit(page);
  await page.getByRole("link", { name: "About Market" }).click();
  await expect(page.getByRole("heading", { name: "Get paid" })).toBeVisible();
  await fit(page);
});

test("Sepolia 1.1.0 · collection and token lookup goes straight to the NFT", async ({ page }) => {
  await page.goto("/1.1.0");
  await searchAgain(page, "0x343d2aE130c4bbEebF6dfF14B1E4e3F40b5D4751 #1");
  await expect(page.getByRole("heading", { name: "Market Print #1" })).toBeVisible();
  await page.getByRole("button", { name: "Buy NFT" }).click();
  await expect(page.getByRole("button", { name: /Connect wallet to review/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm" })).toHaveCount(0);
  await fit(page);
});
