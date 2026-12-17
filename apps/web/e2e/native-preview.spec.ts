import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createPublicClient, http, parseAbiItem } from "viem";
import { foundry } from "viem/chains";

// Use the disposable chain seeded by native-local.test.ts. This provider can only read.
const manifestPath = process.env.MARKET_NATIVE_LOCAL_MANIFEST;
const rpc = "http://127.0.0.1:18545";

test("inspect, select, simulate and invalidate a native order", async ({ page }) => {
  test.skip(!manifestPath, "Requires private native lifecycle fixtures");
  const deployment = JSON.parse(readFileSync(manifestPath!, "utf8"));
  const pub = createPublicClient({ chain: foundry, transport: http(rpc) });
  expect(await pub.getChainId()).toBe(31337);
  const before = await pub.getBlockNumber({ cacheTime: 0 });
  const {main, button} = await openInspector(page);
  const id = main.getByLabel("Action or receipt ID");
  await id.fill("0");
  await button("Inspect ID").press("Enter");
  await expect(main.getByRole("alert")).toContainText("Read or simulation failed");
  await expect(main.getByRole("alert")).toBeFocused();
  await id.fill(String(deployment.rateId));
  await button("Inspect ID").press("Enter");
  await expect(main.locator('dt:has-text("Use cost per unit") + dd')).toHaveText("0 ETH");
  await expect(main.getByText("Protected reserve")).toHaveCount(0);
  await expect(main.getByText(/Unknown. Check the target/)).toBeVisible();
  const declaration = main.getByLabel("Function declaration (optional)");
  await expect(main.getByText(/Showing the selector and raw words/)).toBeVisible();
  await declaration.fill("function paint(uint24 next)");
  await expect(main.getByText(/Declaration incompatible/)).toBeVisible();
  await declaration.fill("function setRate(uint16 next)");
  await expect(main.getByText("setRate(Number(0…100))", {exact:true})).toBeVisible();
  const ask = main.getByText(/Ask #/).locator("..");
  await ask.getByRole("button", {name:"Select order"}).press("Enter");
  const mode = main.getByRole("combobox");
  await mode.selectOption("buyAndExecute");
  await button("Simulate exact transaction").press("Enter");
  await expect(main.getByText("setRate(0)", {exact:true})).toBeVisible();
  await main.getByText("Raw target calldata").click();
  await expect(main.locator("details[open] pre")).toHaveText(/^0x[a-f0-9]{8}0{64}$/i);
  await expect(main.getByText("Purchased units retained")).toBeVisible();
  await expect(main.locator('dt:has-text("Purchased units retained") + dd')).toHaveText("1");
  await expect(main.locator('dt:has-text("Exact ETH sent") + dd')).toHaveText("1 ETH");
  await main.getByLabel("Units to exercise").fill("2");
  await expect(main.getByText("Simulation succeeded at observed state")).toHaveCount(0);
  await mode.selectOption("replaceBid");
  await expect(button("Simulate exact transaction")).toBeDisabled();
  await button("Read my bid").press("Enter");
  await expect(main.getByText(/1 remaining at 1 ETH each/)).toBeVisible();
  await main.getByLabel("New remaining quantity").fill("1");
  await main.getByLabel("New price per unit (wei)").fill("1200000000000000000");
  await button("Simulate exact transaction").press("Enter");
  await expect(main.locator('dt:has-text("Exact ETH sent") + dd')).toHaveText("0.2 ETH");
  await expect(main.locator('dt:has-text("New bid escrow") + dd')).toHaveText("1.2 ETH");
  await expect(main.getByText("Expected credit release")).toHaveCount(0);
  await main.getByRole("heading", {name:"Simulate native operation"}).locator("..").screenshot({
    style:"nextjs-portal { display: none !important; }",
    path:test.info().outputPath("raise-bid.png"),
  });
  await main.getByLabel("New price per unit (wei)").fill("800000000000000000");
  await expect(main.getByText("Simulation succeeded at observed state")).toHaveCount(0);
  await button("Simulate exact transaction").press("Enter");
  await expect(main.locator('dt:has-text("Exact ETH sent") + dd')).toHaveText("0 ETH");
  await expect(main.locator('dt:has-text("Expected credit release") + dd')).toHaveText(/^0.2 ETH to /);
  await main.getByRole("heading", {name:"Simulate native operation"}).locator("..").screenshot({
    style:"nextjs-portal { display: none !important; }",
    path:test.info().outputPath("reduce-bid.png"),
  });
  await mode.selectOption("transfer");
  await expect(main.getByText(/Check its exit path/)).toBeVisible();
  await button("Read settled credit").click();
  await button("Prepare withdrawal").press("Enter");
  await expect(mode).toBeFocused();
  await expect(mode).toHaveValue("withdraw");
  await button("Simulate exact transaction").press("Enter");
  await expect(main.getByText("Observed caller credit")).toBeVisible();
  expect(await pub.getBlockNumber({cacheTime:0})).toBe(before);
});


async function openInspector(page: Page) {
  await page.addInitScript(({rpc}) => {
    const provider = {
      async request({method, params}: {method: string; params?: unknown[]}) {
        if (method === "eth_requestAccounts") method = "eth_accounts";
        if (!["eth_accounts", "eth_chainId", "eth_getBalance", "eth_getCode", "eth_call", "eth_blockNumber"].includes(method)) {
          throw new Error("Read-only local RPC");
        }
        const response = await fetch(rpc, { method: "POST", headers: {"content-type": "application/json"},
          body: JSON.stringify({jsonrpc: "2.0", id: 1, method, params: params ?? []}) });
        const data = await response.json();
        if (data.error) throw new Error(data.error.message);
        return data.result;
      },
      on() { return provider; },
      removeListener() { return provider; },
    };
    Object.defineProperty(window, "ethereum", { value: provider });
    const info = {uuid:"4db40b37-1d28-4bbd-84d8-a0732df4f08e", name:"Anvil", rdns:"local.anvil",
      icon:"data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>"};
    const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", {detail:{provider,info}}));
    window.addEventListener("eip6963:requestProvider", announce);
    announce();
  }, {rpc});

  await page.goto("/native-preview");
  const main = page.getByRole("main").filter({hasText:"Native action inspector"}).last();
  const button = (name: string) => main.getByRole("button", {name, exact:true});
  // The account change invalidates all earlier reads and draft operations.
  await expect(button("Simulate exact transaction")).toBeEnabled();
  return {main, button};
}

test("expired units still transfer and receipts remain claimable without submitting", async ({page}) => {
  test.skip(!manifestPath, "Requires private native lifecycle fixtures");
  const deployment = JSON.parse(readFileSync(manifestPath!, "utf8"));
  const pub = createPublicClient({chain: foundry, transport: http(rpc)});
  expect(await pub.getChainId()).toBe(31337);
  const before = await pub.getBlockNumber({cacheTime: 0});
  const uses = await pub.getLogs({
    address: deployment.contracts.Market.address,
    event: parseAbiItem("event Executed(uint256 indexed id, address indexed holder, address indexed beneficiary, uint256 units, bytes32 resultHash, uint256 receiptId)"),
    args: {holder: deployment.incomeOwner},
    fromBlock: 0n, toBlock: before, strict: true,
  });
  const use = uses.filter(log => log.args.receiptId !== 0n).at(-1);
  expect(use, "Run native-local.test.ts on the preview chain first").toBeDefined();
  const {main, button} = await openInspector(page);
  const id = main.getByLabel("Action or receipt ID");
  const mode = main.getByRole("combobox");
  await id.fill(use!.args.id.toString());
  await button("Inspect ID").press("Enter");
  await expect(main.getByText("Expired · Consumable")).toBeVisible();
  await expect(main.getByText(/Expired units remain transferable/)).toBeVisible();
  await expect(main.getByText(/Trading has ended/)).toBeVisible();
  await expect(main.locator('dt:has-text("Connected balance") + dd')).toHaveText("1");
  await expect(main.locator('dt:has-text("Outstanding / issued") + dd')).toHaveText("1 of 3");
  await expect(main.locator('dt:has-text("Use cost per unit") + dd')).toHaveText("0.000000000000001 ETH");
  await expect(mode.locator('option[value="surrender"]')).toHaveCount(0);
  await expect(main.getByText(/surrender/i)).toHaveCount(0);

  await mode.selectOption("execute");
  await button("Simulate exact transaction").press("Enter");
  await expect(main.getByRole("alert")).toContainText("Read or simulation failed");
  await mode.selectOption("transfer");
  await main.getByLabel("Recipient or beneficiary").fill(deployment.rateOwner);
  await button("Simulate exact transaction").press("Enter");
  await expect(main.getByText("Simulation succeeded at observed state")).toBeVisible();
  await expect(main.getByText("Expected credit release")).toHaveCount(0);

  await id.fill(use!.args.receiptId.toString());
  await button("Inspect ID").press("Enter");
  await button("Prepare receipt claim").press("Enter");
  await expect(mode).toBeFocused();
  await expect(mode).toHaveValue("claimReceipt");
  await button("Simulate exact transaction").press("Enter");
  await expect(main.getByText("Simulation succeeded at observed state")).toBeVisible();
  expect(await pub.getBlockNumber({cacheTime:0})).toBe(before);
});

test("build typed terms, inspect code pin, simulate and switch to raw JSON", async ({page}) => {
  test.skip(!manifestPath, "Requires private native lifecycle fixtures");
  const deployment = JSON.parse(readFileSync(manifestPath!, "utf8"));
  const pub = createPublicClient({chain: foundry, transport: http(rpc)});
  expect(await pub.getChainId()).toBe(31337);
  const before = await pub.getBlockNumber({cacheTime: 0});
  const {main, button} = await openInspector(page);
  await main.getByRole("combobox", {name:"Operation"}).selectOption("create");
  await main.getByLabel("Target contract").fill(deployment.contracts.Payments.address);
  await main.getByLabel("Surplus recipient").fill(deployment.rateOwner);
  const signature = main.getByLabel("Function declaration", {exact:true});
  await signature.fill("function unsupported(bytes data)");
  await expect(button("Build terms")).toBeDisabled();
  await signature.fill("function setApprovalForAll(address operator, bool approved)");
  await main.getByRole("group", {name:"approved · bool"}).getByLabel("Source").selectOption("Number");
  await expect(main.getByLabel("Minimum", {exact:true})).toHaveValue("0");
  await expect(main.getByLabel("Maximum", {exact:true})).toHaveValue("1");
  await main.getByLabel("Literal value").fill("0x52908400098527886E0F7030069857D2E4169Ee7");
  await button("Build terms").click();
  await expect(main.getByRole("alert")).toContainText("Check the literal address and checksum.");
  await signature.fill("function withdraw(address to, uint256 amount)");
  await main.getByRole("group", {name:"to · address"}).getByLabel("Source").selectOption("Beneficiary");
  await main.getByRole("group", {name:"amount · uint256"}).getByLabel("Source").selectOption("Number");
  await main.getByLabel("Minimum", {exact:true}).fill("0");
  await main.getByLabel("Maximum", {exact:true}).fill("100");
  await button("Build terms").press("Enter");
  const rule = main.getByText("withdraw(Beneficiary, Number(0…100))", {exact:true});
  await expect(rule).toBeVisible();
  await button("Simulate exact transaction").click();
  const success = main.getByText("Simulation succeeded at observed state");
  await expect(success).toBeVisible();
  const format = main.getByLabel("Specification format");
  await format.selectOption("raw");
  await expect(success).toHaveCount(0);
  await button("Copy built terms into JSON").click();
  const spec = JSON.parse(await main.getByLabel(/Immutable Spec JSON/).inputValue());
  expect(spec.targetHash).toBe(deployment.contracts.Payments.runtimeKeccak);
  expect(spec.surplusTo.toLowerCase()).toBe(deployment.rateOwner.toLowerCase());
  expect(spec.words.map((word:{source:number})=>word.source)).toEqual([3,5]);
  await button("Simulate exact transaction").click();
  await expect(success).toBeVisible();
  await format.selectOption("builder");
  await main.getByLabel("Maximum", {exact:true}).fill("99");
  await expect(rule).toHaveCount(0);
  await expect(button("Simulate exact transaction")).toBeDisabled();
  expect(await pub.getBlockNumber({cacheTime:0})).toBe(before);
});
