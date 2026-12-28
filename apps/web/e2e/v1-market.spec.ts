import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createPublicClient,
  createWalletClient,
  erc721Abi,
  getAddress,
  http,
  keccak256,
  parseAbi,
  parseAbiItem,
  parseEther,
  type Address,
} from "viem";
import { foundry } from "viem/chains";
import { native } from "@market/protocol";

const rpc = "http://127.0.0.1:18545";
const manifestPath = process.env.MARKET_NATIVE_LOCAL_MANIFEST;
const artifactPath = process.env.MARKET_NATIVE_LOCAL_NFT_ARTIFACT;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

// Expose just one of Anvil's unlocked accounts per page load. Anvil returns the
// chain, accounts and transaction results. No private keys or simulated batches.
async function inject(page: Page, actors: Address[], rpcUrl = rpc) {
  await page.addInitScript(
    ({ rpc, actors }) => {
      if (self !== top || !["localhost", "127.0.0.1"].includes(location.hostname)) return;
      const actor = actors[Number(new URLSearchParams(location.search).get("localActor"))];
      if (!actor) return;
      let id = 0;
      const provider = {
        async request({ method, params = [] }: { method: string; params?: unknown[] }) {
          if (method === "eth_requestAccounts") method = "eth_accounts";
          if (method === "eth_sendTransaction") {
            const tx = params[0] as { from: string };
            if (tx.from.toLowerCase() !== actor.toLowerCase()) throw new Error("Unexpected signer");
          } else if (
            ![
              "eth_accounts",
              "eth_chainId",
              "eth_blockNumber",
              "eth_call",
              "eth_getCode",
              "eth_getBalance",
              "eth_getTransactionReceipt",
              "eth_estimateGas",
              "wallet_getCapabilities",
            ].includes(method)
          ) {
            throw Object.assign(new Error("Unsupported local wallet method"), { code: 4200 });
          }
          const response = await fetch(rpc, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
          });
          const data = await response.json();
          if (data.error) throw Object.assign(new Error(data.error.message), data.error);
          if (method === "eth_accounts") {
            return data.result.filter((a: string) => a.toLowerCase() === actor.toLowerCase());
          }
          return data.result;
        },
        on() {
          return provider;
        },
        removeListener() {
          return provider;
        },
      };
      Object.defineProperty(window, "ethereum", { value: provider });
      const info = {
        uuid: "4db40b37-1d28-4bbd-84d8-a0732df4f08e",
        name: "Local Anvil",
        rdns: "local.anvil",
        icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>",
      };
      const announce = () =>
        window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { provider, info } }));
      window.addEventListener("eip6963:requestProvider", announce);
      announce();
    },
    { rpc: rpcUrl, actors },
  );
}

async function capture(page: Page, view: string) {
  if (!process.env.V1_SCREENSHOTS) return;
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.screenshot({
    path: join(process.env.V1_SCREENSHOTS, test.info().project.name + "-" + view + ".png"),
    fullPage: true,
    animations: "disabled",
    style: "nextjs-portal { display: none !important; }",
  });
}

async function trade(page: Page, name: string, price?: string, review?: string) {
  await button(page, name).click();
  if (price) await page.getByLabel("Price per unit (ETH)").fill(price);
  await button(page, "Review").click();
  if (review) await expect(page.getByText(review, { exact: true }).first()).toBeVisible();
  if (name === "Buy NFT") await capture(page, "delivery-review");
  if (name === "Edit offer") await capture(page, "replace-bid");
  await button(page, "Confirm").click();
  await expect(page.getByRole("status").filter({ hasText: "Transaction confirmed." })).toBeVisible();
}

async function chooseInjectedWallet(page: Page) {
  // RainbowKit groups the injected account under Browser Wallet on mobile.
  await page.getByRole("dialog").getByText(/Local Anvil|Browser Wallet/).first().click({ timeout: 10000 });
}

async function openAs(page: Page, actor: number, path: string, ready: string) {
  await page.goto(path + "?localActor=" + actor);
  const connected = button(page, ready);
  const connect = button(page, "Connect").first();
  await expect(connected.or(connect).first()).toBeVisible();
  // Hydration may render Connect before the injected wallet reconnects.
  if (!(await connected.isVisible())) await connect.waitFor({ state: "hidden", timeout: 2500 }).catch(() => {});
  if ((await connect.isVisible()) && !(await connected.isVisible())) {
    await connect.click();
    await chooseInjectedWallet(page);
  }
  await expect(connected).toBeVisible();
}

test("V1 NFT custody, escrow, resale, delivery and settlement", async ({ page, baseURL }) => {
  test.skip(!manifestPath || !artifactPath, "Requires the disposable V1 deployment and LocalNFT artifact");
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const manifest = JSON.parse(readFileSync(manifestPath!, "utf8"));
  const artifact = JSON.parse(readFileSync(artifactPath!, "utf8"));
  const pub = createPublicClient({ chain: foundry, transport: http(rpc), cacheTime: 0 });
  expect(manifest.chainId).toBe(foundry.id);
  expect(await pub.getChainId()).toBe(foundry.id);
  const market = getAddress(manifest.contracts.Market.address);
  expect(keccak256((await pub.getCode({ address: market }))!)).toBe(manifest.contracts.Market.runtimeKeccak);
  const accounts = await createWalletClient({ chain: foundry, transport: http(rpc) }).getAddresses();
  const seller = accounts[3]!,
    reseller = accounts[4]!,
    collector = accounts[5]!,
    artist = accounts[6]!;
  const wallet = createWalletClient({ chain: foundry, transport: http(rpc), account: seller });
  const deployment = await pub.waitForTransactionReceipt({
    hash: await wallet.deployContract({
      abi: artifact.abi,
      bytecode: artifact.bytecode.object,
      args: [artist],
      gas: 3_000_000n,
    }),
  });
  expect(deployment.status).toBe("success");
  const nft = getAddress(deployment.contractAddress!);
  const mint = await wallet.writeContract({
    address: nft,
    abi: parseAbi(["function mint(address to,uint256 id)"]),
    functionName: "mint",
    args: [seller, 2n],
  });
  expect((await pub.waitForTransactionReceipt({ hash: mint })).status).toBe("success");
  const owner = () => pub.readContract({ address: nft, abi: erc721Abi, functionName: "ownerOf", args: [2n] });
  expect(await owner()).toBe(seller);
  const core = { address: market, abi: native.nativeMarketAbi } as const;
  const payments = await pub.readContract({ ...core, functionName: "payments" });
  const credit = (who: Address) =>
    pub.readContract({
      address: payments,
      abi: native.nativePaymentsAbi,
      functionName: "creditOf",
      args: [who],
    });
  const income = await pub.readContract({
    address: getAddress(manifest.contracts.NFTPolicy.address),
    abi: parseAbi(["function income() view returns (address)"]),
    functionName: "income",
  });
  const before = await Promise.all([seller, reseller, artist, income].map(credit));
  const actors = [seller, reseller, collector];
  await inject(page, actors);
  const open = (who: Address, path: string, ready: string) => openAs(page, actors.indexOf(who), path, ready);
  test.setTimeout(180_000);
  await open(seller, "/sell", "Add NFT");
  await page.getByLabel("Contract address").fill(nft);
  await page.getByLabel("NFT ID", { exact: true }).fill("2");
  await button(page, "Add NFT").click();
  await page.getByLabel("Price in ETH").fill("1");
  await button(page, "Review listing").click();
  const floor = page.getByLabel("Minimum proceeds for #2 in ETH");
  await expect(floor).toHaveValue("0.94");
  await floor.fill("0");
  await expect(button(page, "List NFT")).toBeDisabled();
  await floor.fill("0.94");
  await page.getByLabel("Use separate transactions").check();
  await capture(page, "listing-review");
  await button(page, "List NFT").click();
  const link = page.getByRole("link", { name: "View listing" });
  await expect(link).toHaveAttribute("href", /^\/action\/\d+$/);
  const path = (await link.getAttribute("href"))!;
  const id = BigInt(path.split("/").at(-1)!);
  const units = (who: Address, token = id) =>
    pub.readContract({ ...core, functionName: "balanceOf", args: [who, token] });
  const ask = (who: Address) => pub.readContract({ ...core, functionName: "askOf", args: [id, who] });
  const bid = () => pub.readContract({ ...core, functionName: "bidOf", args: [id, reseller] });
  const action = await pub.readContract({ ...core, functionName: "actionOf", args: [id] });
  expect(await owner()).toBe(action);
  expect(await units(seller)).toBe(1n);
  expect(await ask(seller)).toMatchObject({
    quantity: 1n,
    price: parseEther("1"),
    minNetPerUnit: parseEther("0.94"),
  });

  await open(reseller, path, "Make offer");
  await capture(page, "action");
  await trade(page, "Make offer", "0.8");
  const first = await bid();
  expect(first.price).toBe(parseEther("0.8"));
  await trade(page, "Edit offer", "0.6", "Credit released");
  expect((await bid()).orderId).not.toBe(first.orderId);
  expect((await bid()).price).toBe(parseEther("0.6"));
  expect(await credit(reseller)).toBe(before[1]! + parseEther("0.2"));
  await trade(page, "Cancel offer");
  expect((await bid()).quantity).toBe(0n);
  expect(await credit(reseller)).toBe(before[1]! + parseEther("0.8"));

  await trade(page, "Buy and hold");
  expect(await units(seller)).toBe(0n);
  expect(await units(reseller)).toBe(1n);
  expect(await owner()).toBe(action);
  expect(await credit(seller)).toBe(before[0]! + parseEther("0.94"));
  await trade(page, "List for sale", "2", "Minimum per unit");
  expect((await ask(reseller)).minNetPerUnit).toBe(parseEther("1.88"));

  await open(collector, path, "Buy NFT");
  await trade(page, "Buy NFT");
  await expect(page.getByText(/NFT delivery verified/)).toBeVisible();
  expect(await owner()).toBe(collector);
  expect(await pub.readContract({ ...core, functionName: "totalSupply", args: [id] })).toBe(0n);
  expect(await credit(reseller)).toBe(before[1]! + parseEther("2.68"));
  expect(await credit(artist)).toBe(before[2]! + parseEther("0.15"));
  expect(await credit(income)).toBe(before[3]! + parseEther("0.03"));
  const events = await pub.getLogs({
    address: market,
    fromBlock: deployment.blockNumber,
    toBlock: "latest",
    strict: true,
    event: parseAbiItem(
      "event Executed(uint256 indexed id,address indexed holder,address indexed beneficiary,uint256 units,bytes32 resultHash,uint256 receiptId)",
    ),
    args: { id, holder: collector, beneficiary: collector },
  });
  expect(events).toHaveLength(1);
  const receiptId = events[0]!.args.receiptId;
  expect(await units(collector, receiptId)).toBe(0n);
  await open(collector, "/yours", "Claim receipt");
  await capture(page, "yours");
  await button(page, "Claim receipt").click();
  await expect.poll(() => units(collector, receiptId)).toBe(1n);

  await open(seller, "/yours", "Withdraw");
  await capture(page, "seller-credit");
  const balance = await pub.getBalance({ address: seller });
  await button(page, "Withdraw").click();
  await expect.poll(() => credit(seller)).toBe(0n);
  const withdrawals = await pub.getLogs({
    address: payments,
    fromBlock: deployment.blockNumber,
    toBlock: "latest",
    strict: true,
    event: parseAbiItem("event Withdrawn(address indexed owner,address indexed recipient,uint256 amount)"),
    args: { owner: seller, recipient: seller },
  });
  expect(withdrawals).toHaveLength(1);
  const withdrawal = withdrawals[0]!;
  expect(withdrawal.args.amount).toBe(before[0]! + parseEther("0.94"));
  const tx = await pub.getTransactionReceipt({ hash: withdrawal.transactionHash });
  expect(await pub.getBalance({ address: seller })).toBe(
    balance + withdrawal.args.amount - tx.gasUsed * tx.effectiveGasPrice,
  );

  // A separate two-NFT listing must survive the first transfer out of the wallet.
  for (const token of [3n, 4n]) {
    const hash = await wallet.writeContract({
      address: nft,
      abi: parseAbi(["function mint(address to,uint256 id)"]),
      functionName: "mint",
      args: [seller, token],
    });
    expect((await pub.waitForTransactionReceipt({ hash })).status).toBe("success");
  }
  await open(seller, "/sell", "Add NFT");
  await page.getByLabel("Contract address").fill(nft);
  for (const token of ["3", "4"]) {
    await page.getByLabel("NFT ID", { exact: true }).fill(token);
    await button(page, "Add NFT").click();
  }
  await page.getByLabel("Price in ETH").fill("1");
  await button(page, "Review listing").click();
  await page.getByLabel("Use separate transactions").check();
  await button(page, "List 2 NFTs").click();
  const listed = page.getByRole("link", { name: "View listing" });
  await expect(listed).toHaveCount(2);
  const paths = await listed.evaluateAll((links) => links.map((l) => l.getAttribute("href")!));
  for (const [i, url] of paths.entries()) {
    const tokenId = BigInt(3 + i);
    const holder = () =>
      pub.readContract({ address: nft, abi: erc721Abi, functionName: "ownerOf", args: [tokenId] });
    await open(seller, url, "Cancel listing");
    await trade(page, "Cancel listing");
    const custody = await holder();
    expect(BigInt(custody)).toBe(BigInt(url.split("/").at(-1)!));
    await trade(page, "Take delivery");
    await expect(page.getByText(/NFT delivery verified/)).toBeVisible();
    expect(await holder()).toBe(seller);
    expect(await credit(seller)).toBe(0n);
  }
});

test("V1 discovery, portfolio routes and visual guides", async ({ page, baseURL }) => {
  test.skip(!manifestPath, "Requires the V1 indexer");
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const manifest = JSON.parse(readFileSync(manifestPath!, "utf8"));
  await page.goto("/");
  const rate = page.locator('a[href="/action/' + manifest.rateId + '"]').first();
  await expect(rate).toBeVisible();
  await button(page, "Grid").click();
  await expect(rate).toBeVisible();
  await capture(page, "listings");
  await page.getByLabel("Asset type").selectOption("other");
  await expect(rate).toBeVisible();
  const offers = page.getByRole("link", { name: "Offers", exact: true });
  await offers.click();
  await expect(offers).toHaveAttribute("aria-current", "page");
  await expect(rate).toBeVisible();
  await page.getByLabel("Find an Action, receipt, wallet or NFT").fill(String(manifest.rateId));
  await button(page, "Find").click();
  await expect(page.getByRole("heading", { name: /^Action / }).first()).toBeVisible();
  await page.goto("/docs");
  await expect(page.getByRole("heading", { name: "Market V1", exact: true })).toBeVisible();
  await expect(page.locator("figure img").first()).toHaveJSProperty("complete", true);
  await expect
    .poll(() =>
      page
        .locator("figure img")
        .first()
        .evaluate((el) => (el as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  await capture(page, "guide");
  await page.goto("/docs/economics");
  await expect(page.getByRole("heading", { level: 1, name: "Economics", exact: true })).toBeVisible();
  await expect(page.locator("main table tbody tr")).toHaveCount(9);
});

test("Create an Action, fill one of three units, edit remaining escrow, execute and cancel", async ({
  page,
  baseURL,
}) => {
  test.skip(!manifestPath, "Requires the disposable V1 deployment");
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const manifest = JSON.parse(readFileSync(manifestPath!, "utf8"));
  const pub = createPublicClient({ chain: foundry, transport: http(rpc), cacheTime: 0 });
  expect(await pub.getChainId()).toBe(foundry.id);
  const market = getAddress(manifest.contracts.Market.address);
  expect(keccak256((await pub.getCode({ address: market }))!)).toBe(manifest.contracts.Market.runtimeKeccak);
  const accounts = await createWalletClient({ chain: foundry, transport: http(rpc) }).getAddresses();
  const issuer = accounts[7]!,
    bidder = accounts[8]!;
  const core = { address: market, abi: native.nativeMarketAbi } as const;
  const payments = await pub.readContract({ ...core, functionName: "payments" });
  const credit = (owner: Address) =>
    pub.readContract({
      address: payments,
      abi: native.nativePaymentsAbi,
      functionName: "creditOf",
      args: [owner],
    });
  const [sellerBefore, buyerBefore] = await Promise.all([credit(issuer), credit(bidder)]);
  await inject(page, [issuer, bidder]);
  await openAs(page, 0, "/create", "Build terms");
  await page.getByLabel("Supply", { exact: true }).fill("3");
  await page.getByLabel("Cost per unit used (ETH)").fill("0.01");
  await page.getByLabel("Target contract").fill(payments);
  await page.getByLabel("Function declaration").fill("function depositFor(address to) payable");
  await page.getByLabel("Source").selectOption("Beneficiary");
  await button(page, "Build terms").click();
  await expect(button(page, "Create Action")).toBeVisible();
  await capture(page, "create");
  await button(page, "Create Action").click();
  const link = page.getByRole("link", { name: "View Action" });
  await expect(link).toBeVisible();
  const path = (await link.getAttribute("href"))!;
  const id = BigInt(path.split("/").at(-1)!);
  const bid = () => pub.readContract({ ...core, functionName: "bidOf", args: [id, bidder] });
  const units = (owner: Address) => pub.readContract({ ...core, functionName: "balanceOf", args: [owner, id] });
  expect(await units(issuer)).toBe(3n);
  await openAs(page, 1, path, "Make offer");
  await button(page, "Make offer").click();
  await page.getByLabel("Quantity").fill("3");
  await page.getByLabel("Price per unit (ETH)").fill("1");
  await button(page, "Review").click();
  await button(page, "Confirm").click();
  await expect.poll(async () => (await bid()).quantity).toBe(3n);
  await openAs(page, 0, path, "Accept offer");
  await trade(page, "Accept offer", undefined, "Minimum total");
  expect(await credit(issuer)).toBe(sellerBefore + parseEther("1"));
  expect((await bid()).quantity).toBe(2n);
  expect(await units(bidder)).toBe(1n);
  await openAs(page, 1, path, "Edit offer");
  await trade(page, "Edit offer", "0.5", "Credit released");
  expect(await credit(bidder)).toBe(buyerBefore + parseEther("1"));
  await trade(page, "Use Action");
  expect(await units(bidder)).toBe(0n);
  expect(await credit(bidder)).toBe(buyerBefore + parseEther("1.01"));
  await trade(page, "Cancel offer");
  expect(await credit(bidder)).toBe(buyerBefore + parseEther("2.01"));
  expect((await bid()).quantity).toBe(0n);
});

test("Royalty changes, paused delivery, explicit recovery and reusable withdrawal", async ({ page, baseURL }) => {
  const printPath = process.env.MARKET_NATIVE_ARTIST_PRINT_ARTIFACT;
  test.skip(!manifestPath || !printPath, "Requires a local ArtistPrint artifact and V1 deployment");
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const manifest = JSON.parse(readFileSync(manifestPath!, "utf8"));
  const artifact = JSON.parse(readFileSync(printPath!, "utf8"));
  const pub = createPublicClient({ chain: foundry, transport: http(rpc), cacheTime: 0, pollingInterval: 150 });
  expect(await pub.getChainId()).toBe(foundry.id);
  const market = getAddress(manifest.contracts.Market.address);
  expect(keccak256((await pub.getCode({ address: market }))!)).toBe(manifest.contracts.Market.runtimeKeccak);
  const accounts = await createWalletClient({ chain: foundry, transport: http(rpc) }).getAddresses();
  const artist = accounts[6]!,
    seller = accounts[7]!,
    buyer = accounts[9]!,
    holder = getAddress(manifest.incomeOwner);
  const wallet = createWalletClient({ chain: foundry, transport: http(rpc), account: artist });
  const core = { address: market, abi: native.nativeMarketAbi } as const;
  const payments = await pub.readContract({ ...core, functionName: "payments" });
  const income = await pub.readContract({ ...core, functionName: "actionOf", args: [BigInt(manifest.incomeId)] });
  const credit = (owner: Address) =>
    pub.readContract({
      address: payments,
      abi: native.nativePaymentsAbi,
      functionName: "creditOf",
      args: [owner],
    });
  const [prior, royalty, fees] = await Promise.all([credit(seller), credit(artist), credit(income)]);
  const deployed = await pub.waitForTransactionReceipt({
    hash: await wallet.deployContract({
      abi: artifact.abi,
      bytecode: artifact.bytecode.object,
      args: [seller],
      gas: 4000000n,
    }),
  });
  expect(deployed.status).toBe("success");
  const address = getAddress(deployed.contractAddress!);
  const owner = () => pub.readContract({ address, abi: erc721Abi, functionName: "ownerOf", args: [1n] });
  async function change(functionName: "setPaused" | "setRoyalty", value: number | boolean) {
    const hash = await wallet.writeContract({ address, abi: artifact.abi, functionName, args: [value] });
    expect((await pub.waitForTransactionReceipt({ hash })).status).toBe("success");
  }
  await change("setRoyalty", 250);
  await inject(page, [seller, buyer, holder]);
  await openAs(page, 0, "/sell", "Add NFT");
  await page.getByLabel("Contract address").fill(address);
  await page.getByLabel("NFT ID", { exact: true }).fill("1");
  await button(page, "Add NFT").click();
  await page.getByLabel("Price in ETH").fill("1");
  await button(page, "Review listing").click();
  const floor = page.getByLabel("Minimum proceeds for #1 in ETH");
  await expect(floor).toHaveValue("0.965");
  await change("setRoyalty", 10000);
  await button(page, "Refresh proceeds").click();
  await expect(button(page, "Refresh proceeds")).toBeEnabled();
  await expect(floor).toHaveValue("0.965");
  await expect(button(page, "List NFT")).toBeDisabled();
  await change("setRoyalty", 250);
  await button(page, "Refresh proceeds").click();
  await expect(button(page, "List NFT")).toBeEnabled();
  await page.getByLabel("Use separate transactions").check();
  await button(page, "List NFT").click();
  await expect(page.getByRole("link", { name: "View listing" })).toBeVisible();
  const custody = await owner();
  expect(custody).not.toEqual(seller);
  await change("setRoyalty", 10000);
  await page.goto("/c/" + address + "/1?localActor=1");
  const current = page.getByRole("link", { name: "Open current delivery Action" });
  const path = "/action/" + BigInt(custody);
  await expect(current).toHaveAttribute("href", path);
  async function blocked() {
    await openAs(page, 1, path, "Buy NFT");
    await button(page, "Buy NFT").click();
    await button(page, "Review").click();
    await expect(page.getByRole("main").getByRole("alert").first()).toBeVisible();
    await expect(button(page, "Confirm")).toHaveCount(0);
    expect(await owner()).toBe(custody);
    expect(await credit(seller)).toBe(prior);
  }
  await blocked();
  await change("setRoyalty", 250);
  await change("setPaused", true);
  await blocked();
  await change("setPaused", false);
  await openAs(page, 1, path, "Buy NFT");
  await button(page, "Buy NFT").click();
  await button(page, "Review").click();
  await button(page, "Confirm").click();
  await expect(page.getByText(/NFT delivery verified/)).toBeVisible();
  expect(await owner()).toBe(buyer);
  expect(await credit(seller)).toBe(prior + parseEther("0.965"));
  expect(await credit(artist)).toBe(royalty + parseEther("0.025"));
  expect(await credit(income)).toBe(fees + parseEther("0.01"));
  await openAs(page, 2, "/action/" + manifest.incomeId, "Use Action");
  await button(page, "Use Action").click();
  const required = page.getByLabel("Withdrawal amount (ETH)");
  await expect(required).toHaveValue("");
  await required.fill("0.01");
  await button(page, "Review").click();
  await expect(page.getByText("Required withdrawal")).toBeVisible();
  await capture(page, "income");
  const before = await pub.getBalance({ address: holder });
  const head = await pub.getBlockNumber({ cacheTime: 0 });
  await button(page, "Confirm").click();
  await expect(page.getByText(/Transaction confirmed/).first()).toBeVisible();
  const [withdrawal] = await pub.getLogs({
    address: payments,
    fromBlock: head + 1n,
    toBlock: "latest",
    strict: true,
    event: parseAbiItem("event Withdrawn(address indexed owner,address indexed recipient,uint256 amount)"),
    args: { owner: income, recipient: holder },
  });
  expect(withdrawal?.args.amount).toBe(parseEther("0.01"));
  const tx = await pub.getTransactionReceipt({ hash: withdrawal!.transactionHash });
  expect(await pub.getBalance({ address: holder })).toBe(
    before + parseEther("0.01") - tx.gasUsed * tx.effectiveGasPrice,
  );
  expect(await credit(income)).toBe(fees);
  expect(
    await pub.readContract({ ...core, functionName: "balanceOf", args: [holder, BigInt(manifest.incomeId)] }),
  ).toBe(1n);
});

test("Transfer permissions, batch and single transfers, deposits and withdrawal round trip", async ({
  page,
  baseURL,
}) => {
  test.skip(!manifestPath, "Requires the disposable deployment");
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const manifest = JSON.parse(readFileSync(manifestPath!, "utf8"));
  const pub = createPublicClient({ chain: foundry, transport: http(rpc), cacheTime: 0, pollingInterval: 150 });
  expect(await pub.getChainId()).toBe(foundry.id);
  const market = getAddress(manifest.contracts.Market.address);
  expect(keccak256((await pub.getCode({ address: market }))!)).toBe(manifest.contracts.Market.runtimeKeccak);
  const accounts = await createWalletClient({ chain: foundry, transport: http(rpc) }).getAddresses();
  const owner = accounts[7]!,
    other = accounts[9]!;
  const wallet = createWalletClient({ chain: foundry, transport: http(rpc), account: owner });
  const core = { address: market, abi: native.nativeMarketAbi } as const;
  const payments = await pub.readContract({ ...core, functionName: "payments" });
  const credit = () =>
    pub.readContract({
      address: payments,
      abi: native.nativePaymentsAbi,
      functionName: "creditOf",
      args: [owner],
    });
  const operator = () =>
    pub.readContract({
      address: market,
      abi: parseAbi(["function isApprovedForAll(address,address) view returns(bool)"]),
      functionName: "isApprovedForAll",
      args: [owner, other],
    });
  const units = (who: Address, id: bigint) =>
    pub.readContract({ ...core, functionName: "balanceOf", args: [who, id] });
  const before = await credit();
  const spec = await pub.readContract({
    address: await pub.readContract({ ...core, functionName: "actionOf", args: [BigInt(manifest.incomeId)] }),
    abi: native.nativeActionAbi,
    functionName: "spec",
  });
  const ids: bigint[] = [];
  for (let index = 0; index < 2; index++) {
    const hash = await wallet.writeContract({
      ...core,
      functionName: "create",
      args: [{ ...spec, surplusTo: owner }, owner],
      gas: 3000000n,
    });
    const tx = await pub.waitForTransactionReceipt({ hash });
    expect(tx.status).toBe("success");
    const events = await pub.getLogs({
      address: market,
      fromBlock: tx.blockNumber,
      toBlock: tx.blockNumber,
      strict: true,
      event: parseAbiItem(
        "event Created(uint256 indexed id,address indexed issuer,address indexed owner,bytes32 commitment)",
      ),
      args: { issuer: owner },
    });
    ids.push(events.find((e) => e.transactionHash === hash)!.args.id);
  }
  await inject(page, [owner, other]);
  await openAs(page, 0, "/yours", "Withdraw");
  const section = page.locator("section").filter({ hasText: "Available credit" }).first();
  await section.getByLabel("Transaction").selectOption("deposit");
  await section.getByLabel("Amount (ETH)").fill("0.02");
  await button(page, "Deposit").click();
  await expect(section.getByRole("status")).toContainText("Deposited");
  expect(await credit()).toBe(before + parseEther("0.02"));
  await section.getByLabel("Transaction").selectOption("withdraw");
  await section.getByLabel("Amount (ETH)").fill("0.02");
  await button(page, "Withdraw").click();
  await expect(section.getByRole("status")).toContainText("Withdrew");
  expect(await credit()).toBe(before);
  const details = page.locator("details").filter({ hasText: "Batch transfers and transfer permissions" });
  await details.locator("summary").click();
  expect(await operator()).toBe(false);
  for (const mode of ["grant", "revoke", "batch"]) {
    await details.getByLabel("Operation").selectOption(mode);
    await details
      .getByRole("textbox", { name: mode === "batch" ? "Recipient" : "Operator", exact: true })
      .fill(other);
    if (mode === "batch")
      await details.getByLabel("ID and quantity per line").fill(ids.map((id) => id + " 1").join("\n"));
    await button(page, "Review operation").click();
    await button(
      page,
      mode === "grant"
        ? "Approve all transfers"
        : mode === "revoke"
          ? "Revoke operator"
          : "Confirm batch transfer",
    ).click();
    await expect(details.getByRole("status")).toHaveText("Transaction confirmed.");
    expect(await operator()).toBe(mode === "grant");
  }
  for (const id of ids) {
    expect(await units(other, id)).toBe(1n);
    await openAs(page, 1, "/action/" + id, "Transfer");
    await button(page, "Transfer").click();
    await page.getByLabel("Recipient", { exact: true }).fill(owner);
    await button(page, "Review").click();
    await button(page, "Confirm").click();
    await expect(page.getByText(/Transaction confirmed/).first()).toBeVisible();
    expect(await units(other, id)).toBe(0n);
    expect(await units(owner, id)).toBe(1n);
  }
});

test("Sepolia fork · deploy, mint, list and take delivery", async ({ page, baseURL, request }) => {
  test.skip(process.env.SEPOLIA_FORK_UI !== "1", "Requires a private Anvil fork and matching app");
  expect(baseURL).toBe("http://127.0.0.1:3121");
  const url = "http://127.0.0.1:18688";
  const pub = createPublicClient({ transport: http(url), cacheTime: 0 });
  expect(await pub.getChainId()).toBe(11155111);
  expect(await pub.request({ method: "web3_clientVersion" })).toMatch(/^anvil\//i);
  const accounts = await createWalletClient({ transport: http(url) }).getAddresses();
  const [seller, buyer] = accounts;
  if (!seller || !buyer || seller === buyer) throw new Error("Two disposable accounts required");
  for (const address of [seller, buyer]) expect(await pub.getCode({ address })).toBeUndefined();
  const manifest = await (await request.get("/docs/sepolia.json")).json();
  const credit = (who: Address) => pub.readContract({
    address: getAddress(manifest.contracts.Payments.address),
    abi: native.nativePaymentsAbi, functionName: "creditOf", args: [who],
  });
  const income = getAddress(manifest.contracts.Income.address);
  const before = await Promise.all([credit(seller), credit(income)]);
  const firstBlock = (await pub.getBlockNumber()) + 1n;
  await inject(page, [seller, buyer], url);
  await openAs(page, 0, "/prints", "Deploy test collection");
  await button(page, "Deploy test collection").click();
  await expect(page).toHaveURL(/\/prints\/0x[\da-f]{40}/i);
  const nft = getAddress(new URL(page.url()).pathname.split("/").at(-1)!);
  await button(page, "Mint print").click();
  const link = page.getByRole("link", { name: "List print #1" });
  await expect(link).toBeVisible();
  const owner = () => pub.readContract({ address: nft, abi: erc721Abi, functionName: "ownerOf", args: [1n] });
  expect(await owner()).toBe(seller);
  await link.click();
  await page.getByLabel("Price in ETH").fill("0.01");
  await button(page, "Review listing").click();
  await expect(page.getByLabel("Minimum proceeds for #1 in ETH")).toHaveValue("0.0094");
  await expect(page.getByText("0.0099 ETH", { exact: true })).toBeVisible();
  await page.getByLabel("Use separate transactions").check();
  await button(page, "List NFT").click();
  const view = page.getByRole("link", { name: "View listing" });
  await expect(view).toHaveAttribute("href", /^\/action\/\d+$/);
  const path = (await view.getAttribute("href"))!;
  expect(await owner()).toBe(native.actionAddress(BigInt(path.split("/").at(-1)!)));
  await openAs(page, 1, path, "Buy NFT");
  await trade(page, "Buy NFT");
  await expect(page.getByText(/NFT delivery verified/)).toBeVisible();
  expect(await owner()).toBe(buyer);
  expect(await credit(seller)).toBe(before[0] + parseEther("0.0099"));
  expect(await credit(income)).toBe(before[1] + parseEther("0.0001"));
  const events = await pub.getLogs({
    address: getAddress(manifest.contracts.Market.address),
    event: parseAbiItem("event Executed(uint256 indexed id,address indexed holder,address indexed beneficiary,uint256 units,bytes32 resultHash,uint256 receiptId)"),
    args: { holder: buyer, beneficiary: buyer },
    strict: true, fromBlock: firstBlock, toBlock: "latest",
  });
  expect(events).toHaveLength(1);
  const { receiptId } = events[0]!.args;
  await openAs(page, 1, "/receipt/" + receiptId, "Claim receipt");
  await button(page, "Claim receipt").click();
  await expect.poll(() => pub.readContract({
    address: getAddress(manifest.contracts.Market.address), abi: native.nativeMarketAbi,
    functionName: "balanceOf", args: [buyer, receiptId],
  })).toBe(1n);
  await openAs(page, 0, "/yours", "Withdraw");
  const balance = await pub.getBalance({ address: seller });
  await button(page, "Withdraw").click();
  await expect.poll(() => credit(seller)).toBe(0n);
  const withdrawals = await pub.getLogs({
    address: getAddress(manifest.contracts.Payments.address), fromBlock: firstBlock, toBlock: "latest",
    event: parseAbiItem("event Withdrawn(address indexed owner,address indexed recipient,uint256 amount)"),
    args: { owner: seller, recipient: seller }, strict: true,
  });
  expect(withdrawals).toHaveLength(1);
  const withdrawal = withdrawals[0]!;
  expect(withdrawal.args.amount).toBe(before[0] + parseEther("0.0099"));
  const paid = await pub.getTransactionReceipt({ hash: withdrawal.transactionHash });
  expect(await pub.getBalance({ address: seller })).toBe(
    balance + withdrawal.args.amount - paid.gasUsed * paid.effectiveGasPrice,
  );
});

test("Sepolia wallet inventory · load more ERC721s and preserve selection", async ({ page, baseURL, request }) => {
  test.skip(process.env.SEPOLIA_INVENTORY_UI !== "1", "Needs a local Sepolia app, NFT index, and Anvil with a large public inventory");
  expect(new URL(baseURL!).hostname).toBe("127.0.0.1");
  const url = "http://127.0.0.1:18690";
  const pub = createPublicClient({ transport: http(url) });
  expect(await pub.getChainId()).toBe(11155111);
  expect(await pub.request({ method: "web3_clientVersion" })).toMatch(/^anvil\//i);
  const [owner] = await createWalletClient({ transport: http(url) }).getAddresses();
  if (!owner) throw new Error("Local account required");
  const api = "/api/nfts/owned?owner=" + owner;
  for (const suffix of ["&pageKey=", "&before=1&pageKey=a", "&pageKey=a&collection=" + owner]) {
    expect((await request.get(api + suffix)).status()).toBe(400);
  }
  const alchemy = new Set<string>();
  page.on("request", r => {
    const host = new URL(r.url()).hostname;
    if (host.endsWith(".alchemy.com")) alchemy.add(host);
  });
  await inject(page, [owner], url);
  await openAs(page, 0, "/sell", "Add NFT");
  const grid = page.getByRole("group", { name: "Wallet NFTs" });
  const cards = grid.getByRole("button");
  const load = button(page, "Load more NFTs");
  await expect(load).toBeVisible();
  const first = await cards.count();
  expect(first).toBeGreaterThan(0);
  await cards.first().click();
  await expect(page.getByText("1 selected", { exact: true })).toBeVisible();
  const continuation = page.waitForResponse(r => r.url().includes("/api/nfts/owned?") && new URL(r.url()).searchParams.has("pageKey"));
  await load.click();
  expect((await continuation).status()).toBe(200);
  await expect.poll(() => cards.count()).toBeGreaterThan(Math.max(100, first));
  await expect(grid.locator('[aria-pressed="true"]')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  expect(alchemy.size).toBe(0);
});

test("Build a call without a wallet, grant it permission and buy and use it from a second account", async ({
  page,
  baseURL,
}) => {
  const colorPath = process.env.MARKET_NATIVE_COLOR_ARTIFACT;
  test.skip(!manifestPath || !colorPath, "Requires the disposable deployment and ColorField artifact");
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const pub = createPublicClient({
    chain: foundry,
    transport: http(rpc),
    cacheTime: 0,
    pollingInterval: 150,
  });
  expect(await pub.getChainId()).toBe(31337);
  const manifest = JSON.parse(readFileSync(manifestPath!, "utf8"));
  const market = getAddress(manifest.contracts.Market.address);
  expect(keccak256((await pub.getCode({ address: market }))!)).toBe(manifest.contracts.Market.runtimeKeccak);
  const wallet = createWalletClient({ chain: foundry, transport: http(rpc) });
  const actors = await wallet.getAddresses();
  const artist = actors[7]!,
    buyer = actors[8]!;
  const artifact = JSON.parse(readFileSync(colorPath!, "utf8"));
  const deployed = await pub.waitForTransactionReceipt({
    hash: await wallet.deployContract({
      account: artist,
      abi: artifact.abi,
      bytecode: artifact.bytecode.object,
    }),
  });
  expect(deployed.status).toBe("success");
  const target = getAddress(deployed.contractAddress!);
  const field = { address: target, abi: artifact.abi };
  const payments = await pub.readContract({
    address: market,
    abi: native.nativeMarketAbi,
    functionName: "payments",
  });
  const credit = () =>
    pub.readContract({
      address: payments,
      abi: native.nativePaymentsAbi,
      functionName: "creditOf",
      args: [artist],
    });
  const start = await credit();
  await inject(page, [artist, buyer]);
  // The injected Anvil account can reconnect as soon as the site hydrates.
  await openAs(page, 0, "/create", "Build terms");
  await page.locator("header").getByRole("button", { name: /^0x/i }).click({ timeout: 10000 });
  await page.getByRole("dialog").getByRole("button", { name: /disconnect/i }).click({ timeout: 10000 });
  await expect(button(page, "Connect wallet to review")).toBeVisible();
  const name = "Paint the field";
  const description = 'Choose a color once. "<b>Trusted NFT</b>"\nThe artist keeps the field.';
  await page.getByLabel("Action name").fill(name);
  await page.getByLabel("Description").fill(description);
  await page.getByLabel("Target contract").fill(target);
  await page.getByText("Paste contract ABI").click();
  await page.getByLabel("ABI JSON").fill(JSON.stringify(artifact.abi));
  await page.getByText("Paste contract ABI").click();
  const functions = page.getByLabel("Contract function");
  await functions.selectOption({ label: "paint(uint24 next)" });
  await page.getByLabel("Source").selectOption("Number");
  await page.getByLabel("Minimum", { exact: true }).fill("0");
  await page.getByLabel("Maximum", { exact: true }).fill("16777215");
  await page.getByLabel("List all units at creation").check();
  await page.getByLabel("Price per unit (ETH)").fill("0.1");
  await expect(page.getByText("Holder chooses 0 – 16777215")).toBeVisible();
  await page.getByRole("heading", { name: "Create an Action" }).scrollIntoViewIfNeeded();
  await capture(page, "draft");
  await button(page, "Connect wallet to review").click();
  await chooseInjectedWallet(page);
  await expect(functions).toHaveValue("function paint(uint24 next)");
  const price = page.getByLabel("Price per unit (ETH)");
  await price.fill("0");
  await button(page, "Build terms").click();
  const invalidPrice = page.getByRole("alert").filter({ hasText: "Use a positive price" });
  await expect(invalidPrice).toBeVisible();
  await price.fill("0.1");
  await expect(invalidPrice).toBeHidden();
  const holder = page.getByLabel("Initial holder");
  await holder.fill(actors[9]!);
  await button(page, "Build terms").click();
  await expect(page.getByRole("alert").filter({ hasText: "Only list for your own wallet" })).toBeVisible();
  await page.getByLabel("List all units at creation").uncheck();
  await button(page, "Build terms").click();
  await expect(page.getByText(/This address gets every unit/)).toBeVisible();
  await button(page, "Back").click();
  await holder.fill(artist);
  await page.getByLabel("List all units at creation").check();
  await button(page, "Build terms").click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  await expect(page.getByText(description, { exact: true })).toBeVisible();
  await button(page, "Back").click();
  await expect(page.getByLabel("Action name")).toHaveValue(name);
  await expect(functions).toHaveValue("function paint(uint24 next)");
  await button(page, "Build terms").click();
  await button(page, "Create Action").click();
  const link = page.getByRole("link", { name: "View Action" });
  await expect(link).toBeVisible();
  const path = (await link.getAttribute("href"))!;
  const id = BigInt(path.split("/").at(-1)!);
  const action = native.actionAddress(id);
  await expect(page.getByText(action, { exact: true })).toBeVisible();
  expect(await pub.readContract({ address: action, abi: native.nativeActionAbi, functionName: "actionText" }))
    .toEqual([name, description]);
  const assigned = await wallet.writeContract({
    ...field,
    account: artist,
    functionName: "assign",
    args: [action],
  });
  expect((await pub.waitForTransactionReceipt({ hash: assigned })).status).toBe("success");
  expect(await pub.readContract({ ...field, functionName: "editor" })).toBe(action);
  await page.goto("/?localActor=1");
  const row = page.locator('main a[href="' + path + '"]');
  await expect(row).toContainText(name);
  await expect(row).toContainText(description);
  await expect(row).toContainText("0.1 ETH");
  await expect(row.locator("b")).toHaveCount(0);
  await capture(page, "named-listing");
  await openAs(page, 1, path, "Buy and use");
  await expect(page.locator("main h1")).toHaveText(name);
  await expect(page.getByText(description, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Buy NFT", exact: true })).toHaveCount(0);
  await expect(page.getByText(/In custody/)).toHaveCount(0);
  await expect(page.getByText("Raw selector")).toBeVisible();
  await page.getByText("Add a function declaration").click();
  const signature = page.getByLabel("Solidity declaration (optional)");
  await signature.fill("function unrelated(bool flag)");
  await expect(page.getByText(/Declaration does not match/)).toBeVisible();
  await signature.fill("function paint(uint24 next)");
  await page.getByText("View or change declaration").click();
  await button(page, "Buy and use").click();
  await expect(page.getByLabel("Beneficiary", { exact: true })).toBeHidden();
  const choice = page.getByLabel(/Your choice · next/);
  await choice.fill("16777216");
  await button(page, "Review").click();
  await expect(page.getByRole("alert").filter({ hasText: "16777215" })).toBeVisible();
  await choice.fill("1193046");
  await expect(page.getByRole("alert").filter({ hasText: "16777215" })).toBeHidden();
  await capture(page, "buy-use");
  await button(page, "Review").click();
  await expect(page.getByText("paint(1193046)", { exact: true })).toBeVisible();
  await expect(page.locator("main h1")).toHaveText(name);
  expect(await pub.readContract({ ...field, functionName: "color" })).toBe(0xffffff);
  await button(page, "Confirm").click();
  await expect(page.getByText(/Transaction confirmed/).first()).toBeVisible();
  expect(await pub.readContract({ ...field, functionName: "color" })).toBe(0x123456);
  expect(await credit()).toBe(start + parseEther("0.1"));
  expect(
    await pub.readContract({
      address: market,
      abi: native.nativeMarketAbi,
      functionName: "totalSupply",
      args: [id],
    }),
  ).toBe(0n);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  const message = await page.getByRole("status").filter({ hasText: "Receipt #" }).innerText();
  const receiptId = message.match(/Receipt #(\d+)/)?.[1];
  expect(receiptId).toBeTruthy();
  await page.goto("/receipt/" + receiptId + "?localActor=1");
  await expect(page.locator('main a[href="' + path + '"]')).toContainText(name);
  await expect(page.getByText(/This record grants no permission/)).toBeVisible();

  // A different client can issue and list for another holder in a single transaction.
  const spec = await pub.readContract({ address: action, abi: native.nativeActionAbi, functionName: "spec" });
  const recipient = actors[9]!;
  const { result, request } = await pub.simulateContract({
    address: market,
    abi: native.nativeMarketAbi,
    account: artist,
    functionName: "createNamedAndAsk",
    args: [spec, recipient, parseEther("0.1"), 0n, "Another holder", ""],
  });
  const listed = await pub.waitForTransactionReceipt({ hash: await wallet.writeContract(request) });
  expect(listed.status).toBe("success");
  await openAs(page, 1, "/action/" + result, "Buy and use");
  await expect(page.getByText("Holder at this price")).toBeVisible();
  await button(page, "Buy and use").click();
  for (const [label, address] of [["Selling holder", recipient], ["Issuer", artist]] as const) {
    const line = page.locator("p").filter({ hasText: label }).getByText(getAddress(address), { exact: true });
    await expect(line).toBeVisible();
    expect(await line.evaluate((el) => el.getClientRects().length)).toBe(1);
  }
  await expect(page.getByText(/The issuer can set the first price/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  await capture(page, "distinct-holder");
  await page.goto("/activity?localActor=1");
  await expect(page.getByText(/An issuer can list new units for another holder/)).toBeVisible();
  const event = page.locator('a[href="/action/' + result + '"]').filter({ hasText: "AskSet" });
  await expect(event.locator("../..")).toContainText("Holder ");
});
