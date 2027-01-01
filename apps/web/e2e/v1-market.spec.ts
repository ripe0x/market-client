import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createPublicClient,
  createTestClient,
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
import { foundry, sepolia } from "viem/chains";
import { native } from "@market/protocol";

const rpc = "http://127.0.0.1:18545";
// Keep each isolated Sepolia UI paired with its own loopback Anvil instance.
function forkRpc(baseURL: string | undefined) {
  if (process.env.SEPOLIA_FORK_RPC) return process.env.SEPOLIA_FORK_RPC;
  if (baseURL === "http://127.0.0.1:3179") return "http://127.0.0.1:18762";
  expect(baseURL).toBe("http://127.0.0.1:3167");
  return "http://127.0.0.1:18752";
}
const manifestPath = process.env.MARKET_NATIVE_LOCAL_MANIFEST;
const artifactPath = process.env.MARKET_NATIVE_LOCAL_NFT_ARTIFACT;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

// The 1.1.0 private-fork suite below reruns against Market 1.0 when SEPOLIA_10_UI=1: same flows,
// a different URL prefix and manifest, and the seller paid straight to their wallet on a UI purchase.
const ten = process.env.SEPOLIA_10_UI === "1";
const forkPrefix = ten ? "/1.0" : "/1.1.0";
const forkManifest = ten ? "/docs/sepolia-1.0.json" : "/docs/sepolia-1.1.0.json";
const notForkRun = process.env.SEPOLIA_FORK_UI !== "1" || (process.env.SEPOLIA_110_UI !== "1" && !ten);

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
  if (name === "Buy now, collect later") await page.getByText("More options", { exact: true }).click();
  await button(page, name).click();
  if (price) await page.getByLabel(/^Price(?: per unit)? \(ETH\)$/).fill(price);
  await button(page, "Review").click();
  if (review) await expect(page.getByText(review, { exact: true }).first()).toBeVisible();
  if (name === "Buy NFT") await capture(page, "delivery-review");
  if (name === "Edit offer") await capture(page, "replace-bid");
  await button(page, "Confirm").click();
  const result: Record<string, string> = {
    "Buy NFT": "The NFT is in your wallet.",
    "Buy now, collect later": "Purchase confirmed.",
    "Make offer": "Offer submitted.",
    "Edit offer": "Offer updated.",
    "Cancel offer": "Offer canceled.",
    "Use Action": "Action used.",
    "Accept offer": "Offer accepted.",
    "Cancel listing": "Listing canceled.",
    "List for sale": "Listed for sale.",
    "Collect NFT": "The NFT is in your wallet.",
  };
  expect(result[name]).toBeTruthy();
  await expect(page.locator("#trade-success")).toContainText(result[name]!);
}

async function chooseInjectedWallet(page: Page) {
  // RainbowKit groups the injected account under Browser Wallet on mobile.
  await page.getByRole("dialog").getByText(/Local Anvil|Browser Wallet/).first().click({ timeout: 10000 });
}

async function openAs(page: Page, actor: number, path: string, ready: string) {
  await page.goto(path + "?localActor=" + actor);
  const connected = ready === "Your NFTs" || ready === "Account"
    ? page.getByRole(ready === "Account" ? "button" : "heading", { name: ready === "Account" ? "Copy address or disconnect" : ready, exact: true })
    : button(page, ready);
  // Buy and offer buttons are also available without a wallet. Check the header.
  const header = page.locator("header").first();
  const connect = header.getByRole("button", { name: "Connect", exact: true });
  const wallet = header.getByRole("link", { name: /^0x/i });
  await expect(wallet.or(connect)).toBeVisible();
  if (await connect.isVisible()) {
    await wallet.waitFor({ state: "visible", timeout: 2000 }).catch(() => {});
    if (await connect.isVisible()) {
      await connect.click();
      await chooseInjectedWallet(page);
    }
  }
  await expect(wallet).toBeVisible();
  if (ready === "Transfer") await page.getByText("More options", { exact: true }).click();
  await expect(connected).toBeVisible();
}

// Disconnecting lives on the account page. Go back without a reload, which would reconnect.
async function disconnect(page: Page) {
  await page.locator("header").getByRole("link", { name: /^0x/i }).click();
  await button(page, "Copy address or disconnect").click();
  await page.getByRole("dialog").getByRole("button", { name: /disconnect/i }).click();
  await expect(page.locator("header").getByRole("button", { name: "Connect", exact: true })).toBeVisible();
  await page.goBack();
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
  await open(seller, "/sell", "Your NFTs");
  await page.getByText("Enter NFT manually", { exact: true }).click();
  await page.getByLabel("Contract address").fill(nft);
  await page.getByLabel("NFT ID", { exact: true }).fill("2");
  await button(page, "Add NFT").click();
  await page.getByLabel("Price in ETH").fill("1");
  await page.getByText("Set a custom minimum").click();
  const floor = page.getByLabel("Minimum you receive for #2 in ETH");
  await expect(floor).toHaveValue("0.94");
  await floor.fill("0");
  await expect(button(page, "List NFT")).toBeDisabled();
  await floor.fill("0.94");
  await page.getByText("Approval and wallet options", { exact: true }).click();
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
  await trade(page, "Edit offer", "0.6", "Added to your balance");
  expect((await bid()).orderId).not.toBe(first.orderId);
  expect((await bid()).price).toBe(parseEther("0.6"));
  expect(await credit(reseller)).toBe(before[1]! + parseEther("0.2"));
  await trade(page, "Cancel offer");
  expect((await bid()).quantity).toBe(0n);
  expect(await credit(reseller)).toBe(before[1]! + parseEther("0.8"));

  await trade(page, "Buy now, collect later");
  expect(await units(seller)).toBe(0n);
  expect(await units(reseller)).toBe(1n);
  expect(await owner()).toBe(action);
  expect(await credit(seller)).toBe(before[0]! + parseEther("0.94"));
  await trade(page, "List for sale", "2", "Minimum per unit");
  expect((await ask(reseller)).minNetPerUnit).toBe(parseEther("1.88"));

  await open(collector, path, "Buy NFT");
  await trade(page, "Buy NFT");
  await expect(page.getByText(/The NFT is in your wallet/)).toBeVisible();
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

  await open(seller, "/account", "Account");
  await capture(page, "seller-credit");
  const balance = await pub.getBalance({ address: seller });
  await page.getByRole("button", { name: /^Withdraw .* ETH to my wallet$/ }).click();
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
  await open(seller, "/sell", "Your NFTs");
  await page.getByText("Enter NFT manually", { exact: true }).click();
  await page.getByLabel("Contract address").fill(nft);
  for (const token of ["3", "4"]) {
    await page.getByLabel("NFT ID", { exact: true }).fill(token);
    await button(page, "Add NFT").click();
  }
  await page.getByLabel("Price in ETH").fill("1");
  await page.getByText("Approval and wallet options", { exact: true }).click();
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
    if (i === 0) {
      await button(page, "Cancel listing").click();
      await page.getByLabel("Keep it in Market to list again").check();
      await button(page, "Review").click();
      await button(page, "Confirm").click();
      await expect(page.locator("#trade-success")).toContainText("still in Market");
      const custody = await holder();
      expect(BigInt(custody)).toBe(BigInt(url.split("/").at(-1)!));
      await trade(page, "Collect NFT");
    } else {
      await trade(page, "Cancel listing");
      const token = BigInt(url.split("/").at(-1)!);
      expect((await pub.readContract({ ...core, functionName: "askOf", args: [token, seller] })).quantity).toBe(0n);
    }
    await expect(page.getByText(/The NFT is in your wallet/)).toBeVisible();
    expect(await holder()).toBe(seller);
    expect(await credit(seller)).toBe(0n);
  }
});

test("V1 discovery, portfolio routes and visual guides", async ({ page, baseURL }) => {
  test.skip(!manifestPath, "Requires the V1 indexer");
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const manifest = JSON.parse(readFileSync(manifestPath!, "utf8"));
  await page.goto("/");
  const rate = page.locator('a[href^="/action/' + manifest.rateId + '?from="]').first();
  await expect(rate).toBeVisible();
  await capture(page, "listings");
  await page.getByLabel("Asset type").selectOption("other");
  await expect(rate).toBeVisible();
  await page.getByLabel("Show", { exact: true }).selectOption("offers");
  await expect(page).toHaveURL(/\/offers/);
  await expect(rate).toBeVisible();
  await page.getByLabel("Find an Action, receipt, wallet or NFT").fill(String(manifest.rateId));
  await button(page, "Find").click();
  await expect(page.getByRole("heading", { name: /^Action / }).first()).toBeVisible();
  await page.goto("/docs");
  await expect(page.getByRole("heading", { name: "Market", exact: true })).toBeVisible();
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
  await openAs(page, 0, "/create", "Review listing");
  await page.getByText(/^Advanced settings/).click();
  await page.getByLabel("Set up first").check();
  await page.getByLabel("Quantity", { exact: true }).fill("3");
  await page.getByLabel("Cost to use per unit (ETH)").fill("0.01");
  await page.getByLabel("Target contract").fill(payments);
  await page.getByLabel("Function declaration").fill("function depositFor(address to) payable");
  await page.getByLabel("Who decides this?").selectOption("Beneficiary");
  await button(page, "Review Action").click();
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
  await trade(page, "Accept offer", undefined, "You receive");
  expect(await credit(issuer)).toBe(sellerBefore + parseEther("1"));
  expect((await bid()).quantity).toBe(2n);
  expect(await units(bidder)).toBe(1n);
  await openAs(page, 1, path, "Edit offer");
  await trade(page, "Edit offer", "0.5", "Added to your balance");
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
  await openAs(page, 0, "/sell", "Your NFTs");
  await page.getByText("Enter NFT manually", { exact: true }).click();
  await page.getByLabel("Contract address").fill(address);
  await page.getByLabel("NFT ID", { exact: true }).fill("1");
  await button(page, "Add NFT").click();
  await page.getByLabel("Price in ETH").fill("1");
  await page.getByText("Set a custom minimum").click();
  const floor = page.getByLabel("Minimum you receive for #1 in ETH");
  await expect(floor).toHaveValue("0.965");
  await change("setRoyalty", 10000);
  // Submitting re-reads the royalty and refuses to list on worse terms than were shown.
  const requoted = page.getByRole("alert").filter({ hasText: "The amount you receive changed" });
  await button(page, "List NFT").click();
  await expect(requoted).toBeVisible();
  await change("setRoyalty", 250);
  await page.getByLabel("Price in ETH").fill("1.0");
  await expect(button(page, "List NFT")).toBeEnabled();
  await page.getByText("Approval and wallet options", { exact: true }).click();
  await page.getByLabel("Use separate transactions").check();
  await button(page, "List NFT").click();
  await expect(page.getByRole("link", { name: "View listing" })).toBeVisible();
  const custody = await owner();
  expect(custody).not.toEqual(seller);
  await change("setRoyalty", 10000);
  await page.goto("/c/" + address + "/1?localActor=1");
  const path = "/action/" + BigInt(custody);
  await expect(button(page, "Buy NFT")).toBeVisible();
  await page.getByText("Technical details", { exact: true }).click();
  await expect(page.locator("dt").filter({ hasText: /^Action$/ }).locator("+ dd")).toHaveText(custody);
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
  await expect(page.getByText(/The NFT is in your wallet/)).toBeVisible();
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
  await expect(page.getByText("0.01 ETH", { exact: true }).first()).toBeVisible();
  await capture(page, "income");
  const before = await pub.getBalance({ address: holder });
  const head = await pub.getBlockNumber({ cacheTime: 0 });
  await button(page, "Confirm").click();
  await expect(page.locator("#trade-success")).toContainText("Action used.");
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
  await openAs(page, 0, "/account", "Account");
  await page.getByText("Add ETH to a balance", { exact: true }).click();
  const add = page.locator("details").filter({ hasText: "Add ETH to a balance" }).last();
  await add.getByLabel("Amount (ETH)").fill("0.02");
  await button(page, "Deposit").click();
  await expect(add.getByRole("status")).toContainText("Deposited");
  expect(await credit()).toBe(before + parseEther("0.02"));
  await button(page, "Withdraw another amount or to another wallet").click();
  const section = page.locator("section").filter({ hasText: "Balance" }).first();
  await section.getByLabel("Amount (ETH)").fill("0.02");
  await section.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(section.getByRole("status")).toContainText("Withdrew");
  expect(await credit()).toBe(before);
  const details = page.locator("details").filter({ hasText: "Transfer several items or approve an operator" }).last();
  await details.locator("summary").click();
  expect(await operator()).toBe(false);
  for (const mode of ["grant", "revoke", "batch"]) {
    await details.getByLabel("Operation").selectOption(mode);
    await details
      .getByRole("textbox", { name: mode === "batch" ? "Recipient" : "Operator", exact: true })
      .fill(other);
    if (mode === "batch")
      await details.getByLabel("ID and quantity per line").fill(ids.map((id) => id + " 1").join("\n"));
    await details.getByRole("button", { name: "Review", exact: true }).click();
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
    await expect(page.locator("#trade-success")).toContainText("Transfer confirmed.");
    expect(await units(other, id)).toBe(0n);
    expect(await units(owner, id)).toBe(1n);
  }
});

test("Sepolia fork · deploy, mint, list and take delivery", async ({ page, baseURL, request }) => {
  test.skip(process.env.SEPOLIA_FORK_UI !== "1", "Requires a private Anvil fork and matching app");
  const current = process.env.SEPOLIA_110_UI === "1";
  const prefix = ten ? "/1.0" : current ? "/1.1.0" : "/1.0.0";
  if (!current && !ten) expect(baseURL).toBe("http://127.0.0.1:3121");
  const url = current || ten ? forkRpc(baseURL) : "http://127.0.0.1:18688";
  const pub = createPublicClient({ transport: http(url), cacheTime: 0 });
  expect(await pub.getChainId()).toBe(11155111);
  expect(await pub.request({ method: "web3_clientVersion" })).toMatch(/^anvil\//i);
  const accounts = await createWalletClient({ transport: http(url) }).getAddresses();
  const [seller, buyer] = accounts;
  if (!seller || !buyer || seller === buyer) throw new Error("Two disposable accounts required");
  for (const address of [seller, buyer]) expect(await pub.getCode({ address })).toBeUndefined();
  const manifest = await (await request.get(ten ? forkManifest : current ? "/docs/sepolia-1.1.0.json" : "/docs/sepolia.json")).json();
  expect("/" + manifest.version).toBe(prefix);
  for (const c of Object.values(manifest.contracts) as { address: Address; runtimeHash: string }[]) {
    expect(keccak256((await pub.getCode({ address: c.address }))!)).toBe(c.runtimeHash);
  }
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
  await expect(page.getByLabel("Minimum you receive for #1 in ETH")).toHaveValue("0.0094");
  await expect(page.getByText("0.0099 ETH", { exact: true }).first()).toBeVisible();
  await page.getByText("Approval and wallet options", { exact: true }).click();
  await page.getByLabel("Use separate transactions").check();
  await capture(page, "listing");
  await button(page, "List NFT").click();
  const view = page.getByRole("link", { name: "View listing" });
  await expect(view).toHaveAttribute("href", new RegExp("^" + prefix.replaceAll(".", "[.]") + "/action/[0-9]+$"));
  const path = (await view.getAttribute("href"))!;
  expect(await owner()).toBe(native.actionAddress(BigInt(path.split("/").at(-1)!)));
  await openAs(page, 1, path, "Buy NFT");
  await expect(button(page, "Buy now, collect later")).toBeHidden();
  await page.getByText("More options", { exact: true }).click();
  await expect(button(page, "Buy now, collect later")).toBeVisible();
  const sellerBefore = await pub.getBalance({ address: seller });
  await trade(page, "Buy NFT");
  await expect(page.getByText(/The NFT is in your wallet/)).toBeVisible();
  expect(await owner()).toBe(buyer);
  // Market 1.0 sends the seller's whole Payments balance to their wallet inside the purchase;
  // 1.1.0 leaves it as credit to withdraw later. Income is credited the fee either way.
  expect(await credit(seller)).toBe(ten ? 0n : before[0] + parseEther("0.0099"));
  expect(await credit(income)).toBe(before[1] + parseEther("0.0001"));
  const events = await pub.getLogs({
    address: getAddress(manifest.contracts.Market.address),
    event: parseAbiItem("event Executed(uint256 indexed id,address indexed holder,address indexed beneficiary,uint256 units,bytes32 resultHash,uint256 receiptId)"),
    args: { holder: buyer, beneficiary: buyer },
    strict: true, fromBlock: firstBlock, toBlock: "latest",
  });
  expect(events).toHaveLength(1);
  const { receiptId } = events[0]!.args;
  await openAs(page, 1, prefix + "/receipt/" + receiptId, "Claim receipt");
  await button(page, "Claim receipt").click();
  await expect(page.getByText(/You own this collectible receipt/)).toBeVisible();
  await expect.poll(() => pub.readContract({
    address: getAddress(manifest.contracts.Market.address), abi: native.nativeMarketAbi,
    functionName: "balanceOf", args: [buyer, receiptId],
  })).toBe(1n);
  await openAs(page, 0, prefix + "/account", "Account");
  if (current) {
    await expect(page.getByRole("button", { name: /In offers/ })).toHaveCount(0);
    const sale = page.locator("article").filter({ hasText: /Sold .* for 0.01 ETH/ }).first();
    await expect(sale).toContainText("You received 0.0099 ETH, including 0.0005 ETH royalty");
    await sale.locator("summary").click();
    await expect(sale.getByText("Traded", { exact: true })).toBeVisible();
    await sale.locator("summary").click();
    const search = page.getByLabel("Find an Action, receipt, wallet or NFT");
    if (!await search.isVisible()) await button(page, "Search").click();
    await search.fill(buyer);
    await search.press("Enter");
    await expect(page).toHaveURL(new RegExp("/1.1.0/a/" + buyer, "i"));
    await openAs(page, 0, prefix + "/account", "Account");
  }
  await capture(page, "yours");
  const payout = "Pay out balance";
  if (current) {
    await page.goto(prefix + "/a/" + income + "?localActor=1");
    await expect(page.getByText(/This belongs to an Action/)).toBeVisible();
    await expect(button(page, payout)).toHaveCount(0);
    await openAs(page, 1, prefix + "/a/" + seller, payout);
    await capture(page, "payout");
  }
  // 1.0 already paid the seller during the purchase (buyer's tx, no seller gas); the other
  // releases pay out now — 1.1.0 via the Action's payout page (buyer triggers it), 1.0.0 via
  // the seller's own withdrawal. Either way exactly one Withdrawn(seller, seller) is expected.
  const balance = ten ? sellerBefore : await pub.getBalance({ address: seller });
  if (current) {
    await button(page, payout).click();
    await expect(page.getByText(/Paid .* to 0x/i)).toBeVisible();
  } else if (!ten) {
    await page.getByRole("button", { name: /^Withdraw .* ETH to my wallet$/ }).click();
  }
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
  expect(getAddress(paid.from)).toBe(current || ten ? buyer : seller);
  expect(await pub.getBalance({ address: seller })).toBe(
    balance + withdrawal.args.amount - (current || ten ? 0n : paid.gasUsed * paid.effectiveGasPrice),
  );
});

test("Market 1.0 fork · purchases pay the seller's wallet", async ({ page, baseURL, request }) => {
  test.skip(process.env.SEPOLIA_10_UI !== "1", "Requires a private Anvil fork of a Market 1.0 deployment and matching app");
  const url = forkRpc(baseURL);
  const pub = createPublicClient({ transport: http(url), cacheTime: 0 });
  expect(await pub.getChainId()).toBe(11155111);
  expect(await pub.request({ method: "web3_clientVersion" })).toMatch(/^anvil\//i);
  const wallet = createWalletClient({ chain: sepolia, transport: http(url) });
  const [seller, buyer] = await wallet.getAddresses();
  if (!seller || !buyer || seller === buyer) throw new Error("Two disposable accounts required");
  for (const address of [seller, buyer]) expect(await pub.getCode({ address })).toBeUndefined();
  // Before a public deployment the fork's manifest exists only in the local build environment.
  const manifest = process.env.NEXT_PUBLIC_PAYOUT_MANIFEST
    ? JSON.parse(process.env.NEXT_PUBLIC_PAYOUT_MANIFEST)
    : await (await request.get("/docs/sepolia-1.0.json")).json();
  expect(manifest.version).toBe("1.0");
  for (const c of Object.values(manifest.contracts) as { address: Address; runtimeHash: string }[]) {
    expect(keccak256((await pub.getCode({ address: c.address }))!)).toBe(c.runtimeHash);
  }
  const market = getAddress(manifest.contracts.Market.address);
  const payments = getAddress(manifest.contracts.Payments.address);
  const income = getAddress(manifest.contracts.Income.address);
  const core = { address: market, abi: native.nativeMarketAbi } as const;
  const credit = (who: Address) => pub.readContract({
    address: payments, abi: native.nativePaymentsAbi, functionName: "creditOf", args: [who],
  });
  const wait = (hash: `0x${string}`) => pub.waitForTransactionReceipt({ hash });
  const purchaseSelector = "0x" + keccak256(new TextEncoder().encode(
    "purchase(uint256,address,uint256,uint256,uint64,uint256,address,uint256)")).slice(2, 10);
  // Every sale below must arrive as one purchase() sent by the buyer that also pays out the seller.
  const payout = async (fromBlock: bigint, amount: bigint) => {
    const logs = await pub.getLogs({
      address: payments, fromBlock, toBlock: "latest",
      event: parseAbiItem("event Withdrawn(address indexed owner,address indexed recipient,uint256 amount)"),
      args: { owner: seller, recipient: seller }, strict: true,
    });
    expect(logs).toHaveLength(1);
    expect(logs[0]!.args.amount).toBe(amount);
    const tx = await pub.getTransaction({ hash: logs[0]!.transactionHash });
    expect(getAddress(tx.from)).toBe(buyer);
    expect(getAddress(tx.to!)).toBe(market);
    expect(tx.input.slice(0, 10)).toBe(purchaseSelector);
  };
  const confirm = async (message: RegExp) => {
    await button(page, "Review").click();
    await button(page, "Confirm").click();
    await expect(page.locator("#trade-success")).toContainText(message);
  };

  // NFT: an earlier balance is delivered together with the sale, Income is credited, the NFT arrives.
  await inject(page, [seller, buyer], url);
  await openAs(page, 0, "/prints", "Deploy test collection");
  await button(page, "Deploy test collection").click();
  await expect(page).toHaveURL(/\/prints\/0x[\da-f]{40}/i);
  const nft = getAddress(new URL(page.url()).pathname.split("/").at(-1)!);
  await button(page, "Mint print").click();
  const link = page.getByRole("link", { name: "List print #1" });
  await expect(link).toBeVisible();
  await link.click();
  await page.getByLabel("Price in ETH").fill("0.01");
  await expect(page.getByLabel("Minimum you receive for #1 in ETH")).toHaveValue("0.0094");
  await page.getByText("Approval and wallet options", { exact: true }).click();
  await page.getByLabel("Use separate transactions").check();
  await button(page, "List NFT").click();
  const view = page.getByRole("link", { name: "View listing" });
  await expect(view).toHaveAttribute("href", /^\/1[.]0\/action\/[0-9]+$/);
  const listing = (await view.getAttribute("href"))!;
  await wait(await wallet.writeContract({
    account: buyer, address: payments, abi: native.nativePaymentsAbi, functionName: "depositFor",
    args: [seller], value: parseEther("0.002"),
  }));
  const incomeBefore = await credit(income);
  let balance = await pub.getBalance({ address: seller });
  let from = (await pub.getBlockNumber()) + 1n;
  await openAs(page, 1, listing, "Buy NFT");
  await capture(page, "10-nft-listing");
  await button(page, "Buy NFT").click();
  await button(page, "Review").click();
  await capture(page, "10-nft-review");
  await button(page, "Confirm").click();
  await expect(page.locator("#trade-success")).toContainText("The NFT is in your wallet.");
  expect(await pub.readContract({ address: nft, abi: erc721Abi, functionName: "ownerOf", args: [1n] })).toBe(buyer);
  // The seller is also the artist here: 0.0094 net plus the 0.0005 royalty, plus the earlier 0.002.
  await payout(from, parseEther("0.0119"));
  expect(await pub.getBalance({ address: seller })).toBe(balance + parseEther("0.0119"));
  expect(await credit(seller)).toBe(0n);
  expect(await credit(income)).toBe(incomeBefore + parseEther("0.0001"));

  // Action: hold one unit, then buy and use another. Its use deposits 0.001 ETH for the buyer.
  const spec = {
    target: payments, targetHash: keccak256((await pub.getCode({ address: payments }))!),
    selector: "0xaa67c919" as const, words: [{ source: 3, value: ("0x" + "0".repeat(64)) as `0x${string}` }],
    minNumber: 0n, maxNumber: 0n, supply: 3n, maxUnits: 1n, consumable: true, deadline: 0n,
    valuePerUnit: parseEther("0.001"), surplusTo: seller,
    policy: "0x0000000000000000000000000000000000000000" as Address,
    policyHash: ("0x" + "0".repeat(64)) as `0x${string}`, policyConfig: "0x" as const,
  };
  const created = await pub.simulateContract({
    ...core, account: seller, functionName: "createAndAsk", args: [spec, seller, parseEther("0.01"), 0n],
  });
  await wait(await wallet.writeContract({ ...created.request, account: seller }));
  const id = created.result as bigint;
  const path = "/1.0/action/" + id;
  const units = (who: Address) => pub.readContract({ ...core, functionName: "balanceOf", args: [who, id] });
  balance = await pub.getBalance({ address: seller });
  from = (await pub.getBlockNumber()) + 1n;
  await openAs(page, 1, path, "Buy unit");
  await capture(page, "10-action-listing");
  await button(page, "Buy unit").click();
  await confirm(/./);
  await capture(page, "10-action-held");
  expect(await units(buyer)).toBe(1n);
  await payout(from, parseEther("0.01"));
  expect(await pub.getBalance({ address: seller })).toBe(balance + parseEther("0.01"));
  const buyerCredit = await credit(buyer);
  from = (await pub.getBlockNumber()) + 1n;
  await page.goto(path + "?localActor=1");
  await button(page, "Buy and use").click();
  await confirm(/./);
  expect(await units(buyer)).toBe(1n);
  expect(await pub.readContract({ ...core, functionName: "totalSupply", args: [id] })).toBe(2n);
  await payout(from, parseEther("0.01"));
  expect(await pub.getBalance({ address: seller })).toBe(balance + parseEther("0.02"));
  expect(await credit(seller)).toBe(0n);
  // The use left ETH in the buyer's Market balance. The account page withdraws it.
  expect(await credit(buyer)).toBe(buyerCredit + parseEther("0.001"));
  await openAs(page, 1, "/1.0/account", "Account");
  await capture(page, "10-buyer-account");
  await page.getByRole("button", { name: /^Withdraw .* ETH to my wallet$/ }).click();
  await expect.poll(() => credit(buyer)).toBe(0n);
  await openAs(page, 0, "/1.0/account", "Account");
  await expect(page.locator("article").filter({ hasText: /Sold .* for 0.01 ETH/ }).first()).toBeVisible();
  await expect(page.getByText(/^Paid to wallet/).first()).toBeVisible();
  await capture(page, "10-seller-account");
  await page.goto("/1.0/help");
  await expect(page.getByText(/tries to send your full balance to your wallet/)).toBeVisible();
  await capture(page, "10-about");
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
  await openAs(page, 0, "/sell", "Your NFTs");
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
  await openAs(page, 0, "/create", "Review listing");
  await disconnect(page);
  await expect(button(page, "Connect wallet to review")).toBeVisible();
  const name = "Paint the field";
  const description = 'Choose a color once. "<b>Trusted NFT</b>"\nThe artist keeps the field.';
  await page.getByLabel("Action name").fill(name);
  await page.getByLabel("Description").fill(description);
  await page.getByLabel("Target contract").fill(target);
  await page.getByText(/^Advanced settings/).click();
  await page.getByText("Paste contract ABI").click();
  await page.getByLabel("ABI JSON").fill(JSON.stringify(artifact.abi));
  await page.getByText("Paste contract ABI").click();
  const functions = page.getByLabel("Contract function");
  await functions.selectOption({ label: "paint(uint24 next)" });
  await page.getByLabel("Who decides this?").selectOption("Number");
  await page.getByLabel("Lowest", { exact: true }).fill("0");
  await page.getByLabel("Highest", { exact: true }).fill("16777215");
  await expect(page.getByLabel("Who gets it?")).toHaveCount(0);
  await page.getByLabel("Price per unit (ETH)").fill("0.1");
  await expect(page.getByText("Chosen when used, 0 to 16777215")).toBeVisible();
  await page.getByRole("heading", { name: "What can the buyer do?" }).scrollIntoViewIfNeeded();
  await capture(page, "draft");
  await button(page, "Connect wallet to review").click();
  await chooseInjectedWallet(page);
  await expect(functions).toHaveValue("function paint(uint24 next)");
  const price = page.getByLabel("Price per unit (ETH)");
  await price.fill("0");
  await button(page, "Review listing").click();
  const invalidPrice = page.getByRole("alert").filter({ hasText: "Enter a price above zero" });
  await expect(invalidPrice).toBeVisible();
  await price.fill("0.1");
  await expect(invalidPrice).toBeHidden();
  await page.getByText(/^Advanced settings/).click();
  const unlisted = page.getByLabel("Set up first");
  await unlisted.check();
  const holder = page.getByLabel("Who gets it?");
  await holder.fill(actors[9]!);
  await expect(button(page, "Review listing")).toHaveCount(0);
  await button(page, "Review Action").click();
  await expect(page.getByText(/This wallet gets every unit/)).toBeVisible();
  await expect(button(page, "List Action")).toHaveCount(0);
  await button(page, "Edit").click();
  await page.getByText(/^Advanced settings/).click();
  await unlisted.uncheck();
  await expect(holder).toHaveCount(0);
  await button(page, "Review listing").click();
  await expect(page.getByText(getAddress(artist), { exact: true }).first()).toBeVisible();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  await expect(page.getByText(description, { exact: true })).toBeVisible();
  await button(page, "Edit").click();
  await expect(page.getByLabel("Action name")).toHaveValue(name);
  await expect(functions).toHaveValue("function paint(uint24 next)");
  await button(page, "Review listing").click();
  // The artist appoints the Action only after it exists.
  await expect(page.getByRole("alert").filter({ hasText: "lowest and highest numbers" })).toBeVisible();
  await button(page, "List Action").click();
  const link = page.getByRole("link", { name: "View listing" });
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
  const row = page.locator('main a[href^="' + path + '?from="]');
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
  await page.getByText("Technical details").click();
  await expect(page.getByText("Raw selector")).toBeVisible();
  const signature = page.getByLabel("Solidity declaration (optional)");
  await signature.fill("function unrelated(bool flag)");
  await expect(page.getByText(/Declaration does not match/)).toBeVisible();
  await signature.fill("function paint(uint24 next)");
  await page.getByText("Technical details").click();
  await button(page, "Buy and use").click();
  await expect(page.getByLabel("Beneficiary", { exact: true })).toBeHidden();
  const choice = page.getByLabel(/^next · 0 to/);
  await choice.fill("16777216");
  await button(page, "Review").click();
  await expect(page.getByRole("alert").filter({ hasText: "16777215" })).toBeVisible();
  await choice.fill("1193046");
  await expect(page.getByRole("alert").filter({ hasText: "16777215" })).toBeHidden();
  await capture(page, "buy-use");
  await button(page, "Review").click();
  await expect(page.getByText("paint(1193046)", { exact: true }).first()).toBeVisible();
  await expect(page.locator("main h1")).toHaveText(name);
  expect(await pub.readContract({ ...field, functionName: "color" })).toBe(0xffffff);
  await button(page, "Confirm").click();
  await expect(page.locator("#trade-success")).toContainText("Purchased and used.");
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
  const href = await page.getByRole("status").getByRole("link", { name: /View receipt/ }).getAttribute("href");
  const receiptId = href?.match(/receipt\/(\d+)$/)?.[1];
  expect(receiptId).toBeTruthy();
  await page.goto("/receipt/" + receiptId + "?localActor=1");
  await expect(page.locator('main a[href="' + path + '"]')).toContainText(name);
  await expect(page.getByText(/optional collectible receipt|Not claimed/)).toBeVisible();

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
  await expect(page.getByText(/Seller ·/)).toBeVisible();
  await button(page, "Buy and use").click();
  await page.locator("summary").filter({ hasText: /^Seller ·/ }).click();
  for (const [label, address] of [["Seller", recipient], ["Creator", artist]] as const) {
    const line = page.locator("details[open] dt").filter({ hasText: new RegExp("^" + label + "$") }).locator("+ dd");
    await expect(line).toHaveText(getAddress(address));
    expect(await line.evaluate((el) => el.getClientRects().length)).toBe(1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  await capture(page, "distinct-holder");
  await page.goto("/activity?localActor=1");
  await expect(page.getByText(/The holder may not have set this price/)).toBeVisible();
  const event = page.locator('a[href="/action/' + result + '"]').filter({ hasText: "Listed" });
  await expect(event.locator("../..")).toContainText("Holder ");
});

async function privateSepolia(baseURL: string | undefined, request: APIRequestContext) {
  const url = forkRpc(baseURL);
  const pub = createPublicClient({ chain: sepolia, transport: http(url), cacheTime: 0 });
  expect(await pub.getChainId()).toBe(sepolia.id);
  expect(await pub.request({ method: "web3_clientVersion" })).toMatch(/^anvil\//i);
  const local = createTestClient({ chain: sepolia, mode: "anvil", transport: http(url) });
  const wallet = createWalletClient({ chain: sepolia, transport: http(url) });
  const { contracts: c } = (await (await request.get(forkManifest)).json()) as typeof import("../public/docs/sepolia-1.1.0.json");
  const market = { address: getAddress(c.Market.address), abi: native.nativeMarketAbi };
  expect(keccak256((await pub.getCode({ address: market.address }))!)).toBe(c.Market.runtimeHash);
  return { pub, wallet, market, local, c, url };
}

test("Sepolia roles · change and restore the rate, then withdraw Income", async ({ page, baseURL, request }) => {
  test.skip(notForkRun, "Private fork only");
  const { pub, wallet, market, local, c, url } = await privateSepolia(baseURL, request);
  const [, , holder, recipient] = await wallet.getAddresses();
  if (!holder || !recipient || holder === recipient) throw new Error("Disposable accounts required");
  const ids = [BigInt(c.Rate.address), BigInt(c.Income.address)];
  const block = BigInt(c.Income.blockNumber);
  const events = await pub.getLogs({
    address: market.address, fromBlock: block, toBlock: block, strict: true,
    event: parseAbiItem("event Created(uint256 indexed id,address indexed issuer,address indexed owner,bytes32 commitment)"),
    args: { issuer: getAddress(c.FeePolicy.address) },
  });
  const owner = events.find(e => e.args.id === ids[0])!.args.owner;
  expect(events.find(e => e.args.id === ids[1])!.args.owner).toBe(owner);
  const rate = async () => (await pub.readContract({
    address: getAddress(c.FeePolicy.address), abi: parseAbi(["function currentFee() view returns (uint16,address)"]),
    functionName: "currentFee",
  }))[0];
  const credit = () => pub.readContract({
    address: getAddress(c.Payments.address), abi: native.nativePaymentsAbi,
    functionName: "creditOf", args: [getAddress(c.Income.address)],
  });
  const move = async (from: Address, to: Address) => {
    const hash = await wallet.writeContract({
      ...market, account: from, functionName: "safeBatchTransferFrom",
      args: [from, to, ids, [1n, 1n], "0x"],
    });
    expect((await pub.waitForTransactionReceipt({ hash })).status).toBe("success");
  };
  expect(await rate()).toBe(100);
  // Local fixture only. The browser receives a disposable account, never the original holder.
  await local.impersonateAccount({ address: owner });
  try {
    await move(owner, holder);
  } finally {
    await local.stopImpersonatingAccount({ address: owner });
  }
  const finish = async (message: string) => {
    await button(page, "Review").click();
    await button(page, "Confirm").click();
    await expect(page.getByRole("status").filter({ hasText: message })).toBeVisible();
  };
  try {
    await inject(page, [holder], url);
    for (const [value, bps] of [["0.25", 25], ["1", 100]] as const) {
      await openAs(page, 0, forkPrefix + "/action/" + ids[0], "Change fee");
      await button(page, "Change fee").click();
      await page.getByLabel("New Market fee, 0 to 1 (%)").fill(value);
      await capture(page, "rate-" + bps);
      await finish("The Market fee is now " + value + "%");
      expect(await rate()).toBe(bps);
    }
    await openAs(page, 0, forkPrefix + "/action/" + ids[1], "Withdraw fees");
    await button(page, "Withdraw fees").click();
    await page.getByLabel("Withdrawal amount (ETH)").fill("0.00001");
    await page.getByLabel("Recipient", { exact: true }).fill(recipient);
    const before = await credit();
    const balance = await pub.getBalance({ address: recipient });
    await capture(page, "income-withdrawal");
    await finish("Withdrew 0.00001 ETH");
    expect(await credit()).toBe(before - parseEther("0.00001"));
    expect(await pub.getBalance({ address: recipient })).toBe(balance + parseEther("0.00001"));
  } finally {
    await move(holder, owner);
  }
});

test("Sepolia recovery · release expired escrow and withdraw to the connected wallet", async ({ page, baseURL, request }) => {
  test.skip(notForkRun, "Private fork only");
  const { pub, wallet, market, local, c, url } = await privateSepolia(baseURL, request);
  const [owner, , , , bidder] = await wallet.getAddresses();
  if (!owner || !bidder || owner === bidder) throw new Error("Disposable accounts required");
  const spec = await pub.readContract({
    address: native.actionAddress(547595473289604512460498673062627733243937332463n),
    abi: native.nativeActionAbi, functionName: "spec",
  });
  const deadline = (await pub.getBlock()).timestamp + 3600n;
  const data = native.nativeCreateData({
    kind: "createAndAsk", owner, spec: { ...spec, surplusTo: owner, deadline },
    price: parseEther("0.002"), minNet: parseEther("0.002"),
    text: { name: "Temporary color change", description: "One color change before expiry." },
  });
  const hash = await wallet.sendTransaction({ account: owner, to: market.address, data });
  const tx = await pub.waitForTransactionReceipt({ hash });
  expect(tx.status).toBe("success");
  const [created] = await pub.getLogs({
    address: market.address, fromBlock: tx.blockNumber, toBlock: tx.blockNumber, strict: true,
    event: parseAbiItem("event Created(uint256 indexed id,address indexed issuer,address indexed owner,bytes32 commitment)"),
    args: { issuer: owner },
  });
  const id = created!.args.id;
  const credit = () => pub.readContract({
    address: getAddress(c.Payments.address), abi: native.nativePaymentsAbi, functionName: "creditOf", args: [bidder],
  });
  expect(await credit()).toBe(0n);
  await inject(page, [bidder], url);
  const path = forkPrefix + "/action/" + id;
  await openAs(page, 0, path, "Make offer");
  // Price 0.002 plus 0.001 use cost. 1.0 renders the combined total inside the Buy-and-use button
  // rather than as a standalone node; either way it must read 0.003 ETH.
  if (ten) await expect(button(page, "Buy and use")).toContainText("0.003 ETH");
  else await expect(page.getByText("0.003 ETH", { exact: true })).toBeVisible();
  const nonce = await pub.getTransactionCount({ address: bidder });
  await disconnect(page);
  await expect(page.locator("header").getByRole("button", { name: "Connect", exact: true })).toBeVisible();
  await button(page, "Make offer").click();
  const offerPrice = page.getByLabel(/^Price(?: per unit)? \(ETH\)$/);
  await offerPrice.fill("0.001");
  await button(page, "Connect wallet to review").click();
  await chooseInjectedWallet(page);
  await expect(button(page, "Review")).toBeVisible();
  await expect(offerPrice).toHaveValue("0.001");
  await expect(button(page, "Confirm")).toHaveCount(0);
  expect(await pub.getTransactionCount({ address: bidder })).toBe(nonce);
  await button(page, "Review").click();
  await expect(page.getByText(/No refund after that/)).toBeVisible();
  await button(page, "Confirm").click();
  await expect(page.locator("#trade-success")).toContainText("Offer submitted.");
  await openAs(page, 0, forkPrefix + "/account", "Account");
  await expect(page.getByRole("button", { name: /In offers/ })).toContainText("0.001 ETH");
  await local.setNextBlockTimestamp({ timestamp: deadline });
  await local.mine({ blocks: 1 });
  await button(page, "Show these offers").click({ timeout: 25000 });
  await expect(page.getByText("Cancel your offer to get 0.001 ETH back")).toBeVisible();
  await capture(page, "expired");
  await page.getByRole("link", { name: "Cancel offer", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Cancel offer", exact: true })).toBeVisible();
  await expect(button(page, "Confirm")).toHaveCount(0);
  await button(page, "Review").click();
  await button(page, "Confirm").click();
  await expect(page.locator("#trade-success")).toContainText("Offer canceled.");
  expect(await credit()).toBe(parseEther("0.001"));
  await openAs(page, 0, forkPrefix + "/account", "Account");
  await button(page, "Withdraw another amount or to another wallet").click();
  const funds = page.locator("section").filter({ hasText: "Balance" }).first();
  await funds.getByLabel("Send to", { exact: true }).fill(owner);
  await button(page, "Review").click();
  await expect(page.getByText("Withdraw 0.001 ETH to " + owner, { exact: false })).toBeVisible();
  await funds.getByLabel("Amount (ETH)").fill("0.0005");
  await expect(button(page, "Continue to wallet")).toHaveCount(0);
  await button(page, "Review").click();
  await expect(page.getByText("Withdraw 0.0005 ETH to " + owner, { exact: false })).toBeVisible();
  await funds.getByLabel("Send to", { exact: true }).fill(bidder);
  await expect(button(page, "Continue to wallet")).toHaveCount(0);
  await button(page, "Withdraw another amount or to another wallet").click();
  expect(await credit()).toBe(parseEther("0.001"));
  await button(page, "Withdraw 0.001 ETH to my wallet").click();
  await expect(page.getByRole("status").filter({ hasText: "Withdrew 0.001 ETH" })).toBeVisible();
  expect(await credit()).toBe(0n);
  await expect(page.getByText(/Last withdrawal · 0.001 ETH/)).toBeVisible();
  await expect(page.getByRole("button", { name: /In offers/ })).toHaveCount(0);
});

test("Sepolia vouchers · direct ETH, deposits, and zero-value use have different consequences", async ({ page, baseURL, request }) => {
  test.skip(notForkRun, "Private fork only");
  const { pub, wallet, market, c, url } = await privateSepolia(baseURL, request);
  const [owner, recipient] = await wallet.getAddresses();
  if (!owner || !recipient || owner === recipient) throw new Error("Disposable accounts required");
  const spec = await pub.readContract({
    address: getAddress(c.Income.address), abi: native.nativeActionAbi, functionName: "spec",
  });
  const data = native.nativeCreateData({
    kind: "create", owner, spec: { ...spec, surplusTo: owner, consumable: true },
    price: 0n, minNet: 0n, text: { name: "One withdrawal", description: "Use once." },
  });
  const hash = await wallet.sendTransaction({ account: owner, to: market.address, data });
  const tx = await pub.waitForTransactionReceipt({ hash });
  expect(tx.status).toBe("success");
  const [created] = await pub.getLogs({
    address: market.address, fromBlock: tx.blockNumber, toBlock: tx.blockNumber, strict: true,
    event: parseAbiItem("event Created(uint256 indexed id,address indexed issuer,address indexed owner,bytes32 commitment)"),
    args: { issuer: owner },
  });
  const id = created!.args.id;
  const voucher = native.actionAddress(id);
  const credit = (who: Address) => pub.readContract({
    address: getAddress(c.Payments.address), abi: native.nativePaymentsAbi, functionName: "creditOf", args: [who],
  });
  const supply = () => pub.readContract({ ...market, functionName: "totalSupply", args: [id] });
  const previous = await credit(owner);
  await inject(page, [owner, recipient], url);
  await openAs(page, 0, forkPrefix + "/create", "Review listing");
  await page.getByText(/^Advanced settings/).click();
  await page.getByLabel("Expiry (optional, local time)").fill("2030-04-10T12:20");
  await expect(page.getByText(/2030.*UTC/).first()).toBeVisible();
  await expect(page.getByLabel("Who gets it?")).toHaveCount(0);
  await page.getByLabel("Set up first").check();
  await page.getByLabel("Who gets it?").fill(recipient);
  await expect(page.getByText(/This wallet gets every unit/)).toBeVisible();
  await expect(button(page, "Review listing")).toHaveCount(0);
  await page.getByLabel("List now").check();
  await expect(page.getByLabel("Who gets it?")).toHaveCount(0);
  await openAs(page, 0, forkPrefix + "/account", "Account");
  await page.getByText("Add ETH to a balance", { exact: true }).click();
  const add = page.locator("details").filter({ hasText: "Add ETH to a balance" }).last();
  await expect(add.getByLabel("Add to the balance of")).toHaveValue(owner);
  await add.getByLabel("Amount (ETH)").fill("0.0001");
  await button(page, "Deposit").click();
  await expect(add.getByRole("status")).toContainText("Deposited");
  await button(page, "Withdraw another amount or to another wallet").click();
  const funds = page.locator("section").filter({ hasText: "Balance" }).first();
  const to = funds.getByLabel("Send to");
  await expect(to).toHaveValue(owner);
  await funds.getByLabel("Amount (ETH)").fill("0.0001");
  await to.fill(voucher);
  await funds.getByRole("button", { name: "Review", exact: true }).click();
  await expect(funds.getByRole("status")).toContainText("sweep");
  expect(await credit(owner)).toBe(previous + parseEther("0.0001"));
  await add.getByLabel("Amount (ETH)").fill("0.0001");
  await add.getByLabel("Add to the balance of").fill(voucher);
  await add.getByRole("button", { name: "Review", exact: true }).click();
  await expect(add.getByRole("status")).toContainText("The Action will own this balance");
  await add.getByRole("button", { name: "Continue to wallet", exact: true }).click();
  await expect(add.getByRole("status")).toContainText("Deposited");
  expect(await credit(voucher)).toBe(parseEther("0.0001"));
  await to.fill(owner);
  await funds.getByLabel("Amount (ETH)").fill("0.0001");
  await funds.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(funds.getByRole("status")).toContainText("Withdrew");
  expect(await credit(owner)).toBe(previous);
  await page.goto(forkPrefix + "/a/" + voucher + "?localActor=1");
  await expect(page.getByText(/This belongs to an Action/)).toBeVisible();
  await expect(button(page, "Pay out balance")).toHaveCount(0);
  await openAs(page, 0, forkPrefix + "/action/" + id, "Use Action");
  await button(page, "Use Action").click();
  const quantity = page.getByLabel("Withdrawal amount (ETH)");
  await quantity.fill("0");
  await button(page, "Review").click();
  await expect(page.getByRole("checkbox", { name: /withdrawal of 0 ETH/ })).toBeVisible();
  await expect(button(page, "Confirm")).toBeDisabled();
  expect(await supply()).toBe(1n);
  await button(page, "Edit").click();
  await quantity.fill("0.0001");
  const beneficiary = page.locator("label").filter({ hasText: /Beneficiary|Recipient/ }).locator("input").first();
  await beneficiary.fill(voucher);
  await button(page, "Review").click();
  await expect(page.getByRole("alert").filter({ hasText: "other than this Action" })).toBeVisible();
  await beneficiary.fill(recipient);
  const balance = await pub.getBalance({ address: recipient });
  await button(page, "Review").click();
  await button(page, "Confirm").click();
  await expect(page.locator("#trade-success")).toContainText("Action used.");
  expect(await pub.getBalance({ address: recipient })).toBe(balance + parseEther("0.0001"));
  expect(await credit(voucher)).toBe(0n);
  expect(await supply()).toBe(0n);
});

test("Sepolia custody · cross-version warning, collection prefill and cancellation", async ({ page, baseURL, request }) => {
  test.skip(notForkRun, "Private fork only");
  test.skip(ten, "The cross-version 'different Market' deposit warning cannot exist on a 1.0-only build that serves no other release");
  const { pub, wallet, market, url } = await privateSepolia(baseURL, request);
  const [seller] = await wallet.getAddresses();
  if (!seller) throw new Error("Disposable seller required");
  const old = await (await request.get("/docs/sepolia.json")).json();
  await inject(page, [seller], url);
  await openAs(page, 0, forkPrefix + "/account", "Account");
  await page.getByText("Add ETH to a balance", { exact: true }).click();
  const add = page.locator("details").filter({ hasText: "Add ETH to a balance" }).last();
  await add.getByLabel("Amount (ETH)").fill("0.0001");
  await add.getByLabel("Add to the balance of").fill(old.contracts.Income.address);
  await add.getByRole("button", { name: "Review", exact: true }).click();
  await expect(add.getByRole("status")).toContainText("different Market");
  await openAs(page, 0, forkPrefix + "/prints", "Deploy test collection");
  await button(page, "Deploy test collection").click();
  await expect(page).toHaveURL(new RegExp(forkPrefix.replaceAll(".", "\\.") + "/prints/0x[\\da-f]{40}", "i"));
  const nft = getAddress(new URL(page.url()).pathname.split("/").at(-1)!);
  await button(page, "Mint print").click();
  await expect(page.getByRole("link", { name: "List print #1" })).toBeVisible();
  const owner = () => pub.readContract({ address: nft, abi: erc721Abi, functionName: "ownerOf", args: [1n] });
  expect(await owner()).toBe(seller);
  await page.goto(forkPrefix + "/c/" + nft + "?localActor=0");
  await page.getByRole("link", { name: "Sell an NFT", exact: true }).click();
  await expect(page.getByLabel("Contract address")).toHaveValue(nft);
  await page.getByLabel("NFT ID", { exact: true }).fill("1");
  await button(page, "Add NFT").click();
  await page.getByLabel("Price in ETH").fill("0.01");
  await expect(page.getByText(/Up to 2 wallet confirmations/)).toBeVisible();
  await button(page, "List NFT").click();
  const link = page.getByRole("link", { name: "View listing" });
  await expect(link).toBeVisible();
  const path = (await link.getAttribute("href"))!;
  const custody = native.actionAddress(BigInt(path.split("/").at(-1)!));
  expect(await owner()).toBe(custody);
  await openAs(page, 0, path, "Cancel listing");
  await expect(button(page, "Return NFT to wallet")).toHaveCount(0);
  await button(page, "Cancel listing").click();
  await page.getByLabel("Keep it in Market to list again").check();
  await button(page, "Review").click();
  await expect(page.getByText("Stays in Market", { exact: true })).toBeVisible();
  await button(page, "Confirm").click();
  await expect(page.locator("#trade-success")).toContainText("Listing canceled. The NFT is still in Market.");
  expect(await owner()).toBe(custody);
  await openAs(page, 0, forkPrefix + "/account", "Account");
  const nfts = page.getByRole("button", { name: /NFTs in Market/ });
  await expect(nfts).toContainText("1");
  await nfts.click();
  await page.locator('main a[href^="' + path + '?from="]').first().click();
  await expect(button(page, "Collect NFT")).toBeVisible();
  await trade(page, "List for sale", "0.01");
  const ask = () => pub.readContract({ ...market, functionName: "askOf", args: [BigInt(custody), seller] });
  expect((await ask()).quantity).toBe(1n);
  const beforeReturn = await pub.getTransactionCount({ address: seller });
  await trade(page, "Cancel listing", undefined, "Returns to your wallet");
  await expect(page.locator("#trade-success")).toContainText("The NFT is in your wallet.");
  expect(await pub.getTransactionCount({ address: seller })).toBe(beforeReturn + 1);
  expect(await owner()).toBe(seller);
  expect((await ask()).quantity).toBe(0n);
  await openAs(page, 0, forkPrefix + "/account", "Account");
  await expect(nfts).toHaveCount(0);
});

test("Sepolia listing · sell a named Action with one confirmation", async ({ page, baseURL, request }) => {
  test.skip(notForkRun, "Private fork only");
  const { pub, wallet, market, c, url } = await privateSepolia(baseURL, request);
  const [seller] = await wallet.getAddresses();
  if (!seller) throw new Error("Disposable seller required");
  await inject(page, [seller], url);
  await openAs(page, 0, forkPrefix + "/sell", "Your NFTs");
  await page.getByRole("link", { name: "Create an Action", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(forkPrefix.replaceAll(".", "\\.") + "/sell\\?tab=new"));
  await expect(page.getByLabel("Quantity", { exact: true })).toHaveValue("1");
  await expect(page.getByLabel("Who gets it?")).toHaveCount(0);
  await expect(page.getByLabel("Set up first")).not.toBeChecked();
  const name = "Credit a friend";
  const description = "Deposit 0.0005 ETH for the recipient.";
  await page.getByLabel("Action name").fill(name);
  await page.getByLabel("Description").fill(description);
  await page.getByLabel("Target contract").fill(getAddress(c.Payments.address));
  await page.getByLabel("Function declaration").fill("function depositFor(address to) payable");
  await page.getByLabel("Who decides this?").selectOption("Beneficiary");
  await page.getByLabel("Price per unit (ETH)").fill("0.0001");
  await page.getByLabel("Cost to use per unit (ETH)").fill("0.0005");
  await button(page, "Review listing").click();
  await expect(page.getByText("0.0005 ETH, paid by the buyer", { exact: true })).toBeVisible();
  await expect(page.getByText(/This call currently fails|Couldn’t test this call/)).toHaveCount(0);
  await expect(button(page, "Create without listing")).toHaveCount(0);
  await capture(page, "action-listing-review");
  const before = await pub.getTransactionCount({ address: seller });
  await button(page, "List Action").click();
  const link = page.getByRole("link", { name: "View listing", exact: true });
  await expect(link).toHaveAttribute("href", new RegExp("^" + forkPrefix.replaceAll(".", "\\.") + "/action/\\d+$"));
  await expect(button(page, "Share listing")).toBeVisible();
  const id = BigInt((await link.getAttribute("href"))!.split("/").at(-1)!);
  expect(await pub.getTransactionCount({ address: seller })).toBe(before + 1);
  const action = { address: native.actionAddress(id), abi: native.nativeActionAbi };
  expect(await pub.readContract({ ...action, functionName: "actionText" })).toEqual([name, description]);
  expect(await pub.readContract({ ...action, functionName: "spec" })).toMatchObject({
    target: getAddress(c.Payments.address), valuePerUnit: parseEther("0.0005"), consumable: true,
    surplusTo: getAddress(seller), supply: 1n, maxUnits: 1n, deadline: 0n,
  });
  expect(await pub.readContract({ ...market, functionName: "balanceOf", args: [seller, id] })).toBe(1n);
  expect(await pub.readContract({ ...market, functionName: "askOf", args: [id, seller] })).toMatchObject({
    quantity: 1n, price: parseEther("0.0001"), minNetPerUnit: parseEther("0.0001"),
  });
});

test("Sepolia portfolio · buy from token lookup and accept an edited offer", async ({ page, baseURL, request }) => {
  test.skip(notForkRun, "Private fork only");
  const { pub, wallet, market, c, url } = await privateSepolia(baseURL, request);
  const [, , , , , seller, buyer] = await wallet.getAddresses();
  if (!seller || !buyer) throw new Error("Two local wallets required");
  const credit = (owner: Address) => pub.readContract({
    address: getAddress(c.Payments.address), abi: native.nativePaymentsAbi, functionName: "creditOf", args: [owner],
  });
  const initial = await credit(seller);
  const fromBlock = (await pub.getBlockNumber()) + 1n;
  await inject(page, [seller, buyer], url);
  await openAs(page, 0, "/prints", "Deploy test collection");
  await button(page, "Deploy test collection").click();
  await expect(page).toHaveURL(/\/prints\/0x[\da-f]{40}/i);
  const nft = getAddress(new URL(page.url()).pathname.split("/").at(-1)!);
  const owner = (i: number) => pub.readContract({ address: nft, abi: erc721Abi, functionName: "ownerOf", args: [BigInt(i)] });
  for (const i of [1, 2]) {
    await openAs(page, 0, forkPrefix + "/prints/" + nft, "Mint print");
    await button(page, "Mint print").click();
    await page.getByRole("link", { name: "List print #" + i }).click();
    await page.getByLabel("Price in ETH").fill("0.01");
    await button(page, "List NFT").click();
    const listing = page.getByRole("link", { name: "View listing" });
    await expect(listing).toBeVisible();
    const path = (await listing.getAttribute("href"))!;
    const id = BigInt(path.split("/").at(-1)!);
    await openAs(page, 1, forkPrefix + "/c/" + nft + "/" + i, "Buy NFT");
    await expect.poll(() => new URL(page.url()).pathname).toBe(path);
    if (i === 1) {
      await trade(page, "Buy NFT");
      await expect(page.getByRole("link", { name: /View receipt/ })).toBeVisible();
    } else {
      await trade(page, "Make offer", "0.006");
      await trade(page, "Edit offer", "0.008");
      await openAs(page, 0, forkPrefix + "/account", "Account");
      await page.getByRole("link", { name: /Offers on/ }).click();
      await page.getByRole("link", { name: "Accept offer", exact: true }).click();
      await expect(button(page, "Confirm")).toHaveCount(0);
      await button(page, "Review").click();
      await button(page, "Confirm").click();
      await expect(page.locator("#trade-success")).toContainText("Offer accepted.");
      expect(await owner(i)).toBe(native.actionAddress(id));
      expect(await pub.readContract({ ...market, functionName: "balanceOf", args: [buyer, id] })).toBe(1n);
      await openAs(page, 1, path, "Collect NFT");
      await trade(page, "Collect NFT");
    }
    expect(await owner(i)).toBe(buyer);
  }
  if (ten) {
    // In 1.0 the Buy NFT sale (i=1) paid the seller's whole balance to their wallet during the
    // purchase; the accepted offer (i=2) is unchanged and stays as credit. So only i=2 remains.
    expect(await credit(seller)).toBe(parseEther("0.00792"));
    const paid = await pub.getLogs({
      address: getAddress(c.Payments.address), fromBlock, toBlock: "latest",
      event: parseAbiItem("event Withdrawn(address indexed owner,address indexed recipient,uint256 amount)"),
      args: { owner: seller, recipient: seller }, strict: true,
    });
    expect(paid).toHaveLength(1);
    expect(paid[0]!.args.amount).toBe(initial + parseEther("0.0099"));
    expect(getAddress((await pub.getTransaction({ hash: paid[0]!.transactionHash })).from)).toBe(buyer);
  } else {
    expect((await credit(seller)) - initial).toBe(parseEther("0.01782"));
  }
});

test("Sepolia listing · warn before publishing a call that fails", async ({ page, baseURL, request }) => {
  test.skip(notForkRun, "Private fork only");
  const { pub, wallet, market, c, url } = await privateSepolia(baseURL, request);
  const [seller] = await wallet.getAddresses();
  if (!seller) throw new Error("Disposable seller required");
  await inject(page, [seller], url);
  await openAs(page, 0, forkPrefix + "/create", "Review listing");
  await page.getByLabel("Target contract").fill(getAddress(c.Payments.address));
  const fn = page.getByLabel("Function declaration");
  const warning = page.getByRole("alert").filter({ hasText: "This call currently fails" });
  const price = page.getByLabel("Price per unit (ETH)");
  // Payments has no such function.
  await fn.fill("function mint(address to, uint256 quantity)");
  await page.getByLabel("Who decides this?").first().selectOption("Beneficiary");
  await page.getByLabel("Who decides this?").nth(1).selectOption("Units");
  await price.fill("0.0001");
  await button(page, "Review listing").click();
  await expect(warning).toContainText("buyers couldn’t use it");
  await expect(button(page, "List anyway")).toBeEnabled();
  await expect(button(page, "List Action")).toHaveCount(0);
  await capture(page, "failing-call-review");
  // The recommended path must drop the sale, not only its label.
  const before = await pub.getTransactionCount({ address: seller });
  await button(page, "Create without listing").click();
  await expect(page.getByRole("heading", { name: "Review Action" })).toBeVisible();
  await expect(warning).toContainText("can’t be used yet");
  await expect(button(page, "List anyway")).toHaveCount(0);
  await button(page, "Create Action").click();
  const link = page.getByRole("link", { name: "View Action", exact: true });
  await expect(link).toBeVisible();
  expect(await pub.getTransactionCount({ address: seller })).toBe(before + 1);
  const id = BigInt((await link.getAttribute("href"))!.split("/").at(-1)!);
  expect(await pub.readContract({ ...market, functionName: "balanceOf", args: [seller, id] })).toBe(1n);
  expect((await pub.readContract({ ...market, functionName: "askOf", args: [id, seller] })).quantity).toBe(0n);

  // A range passes when either end works. A bool is encoded as 0 or 1.
  await openAs(page, 0, forkPrefix + "/create", "Review listing");
  await page.getByLabel("Target contract").fill(market.address);
  await fn.fill("function setApprovalForAll(address operator, bool approved)");
  await page.getByLabel("Who decides this?").first().selectOption("Beneficiary");
  await page.getByLabel("Who decides this?").nth(1).selectOption("Number");
  await price.fill("0.0001");
  await button(page, "Review listing").click();
  await expect(button(page, "List Action")).toBeVisible();
  await expect(warning).toHaveCount(0);

  // The test service can be unavailable without blocking or approving the listing.
  await page.route(url + "/**", async (route) => {
    if (route.request().postData()?.includes("eth_simulateV1")) return route.abort("connectionfailed");
    await route.continue();
  });
  await button(page, "Edit").click();
  await button(page, "Review listing").click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn’t test this call" })).toBeVisible();
  await expect(button(page, "List Action")).toBeEnabled();
  await page.unrouteAll({ behavior: "wait" });

  // A range that fails at both ends is not proof that every number fails.
  await openAs(page, 0, forkPrefix + "/create", "Review listing");
  await page.getByLabel("Target contract").fill(getAddress(c.Payments.address));
  await fn.fill("function missing(uint256 value)");
  await page.getByLabel("Who decides this?").first().selectOption("Number");
  await page.getByLabel("Lowest", { exact: true }).fill("1");
  await page.getByLabel("Highest", { exact: true }).fill("5");
  await price.fill("0.0001");
  await button(page, "Review listing").click();
  await expect(page.getByRole("alert").filter({ hasText: "lowest and highest numbers a buyer can choose" })).toBeVisible();
  await expect(button(page, "List Action")).toBeVisible();
  await expect(button(page, "List anyway")).toHaveCount(0);
});

test("Sepolia preview · show what a purchase moves and warn when it fails", async ({ page, baseURL, request }) => {
  test.skip(notForkRun, "Private fork only");
  const { pub, wallet, market, c, url } = await privateSepolia(baseURL, request);
  const accounts = await wallet.getAddresses();
  const seller = accounts[5]!, buyer = accounts[6]!, friend = accounts[9]!;
  const payments = getAddress(c.Payments.address);
  const credit = (who: Address) => pub.readContract({
    address: payments, abi: native.nativePaymentsAbi, functionName: "creditOf", args: [who],
  });
  await inject(page, [seller, buyer], url);
  const list = async (name: string, target: Address, fn: string, sources: string[], cost: string, confirm: string) => {
    await openAs(page, 0, forkPrefix + "/create", "Review listing");
    await page.getByLabel("Action name").fill(name);
    await page.getByLabel("Target contract").fill(target);
    await page.getByLabel("Function declaration").fill(fn);
    for (const [i, source] of sources.entries()) await page.getByLabel("Who decides this?").nth(i).selectOption(source);
    await page.getByLabel("Price per unit (ETH)").fill("0.0001");
    await page.getByLabel("Cost to use per unit (ETH)").fill(cost);
    await button(page, "Review listing").click();
    await button(page, confirm).click();
    return (await page.getByRole("link", { name: "View listing", exact: true }).getAttribute("href"))!;
  };
  const result = page.getByRole("region", { name: "Expected result" });
  const warning = page.getByText("Buy and use currently fails when tested.");

  // The preview must name the chosen recipient, and match what the transaction then does.
  const gift = await list("Credit a friend", payments, "function depositFor(address to) payable", ["Beneficiary"], "0.0005", "List Action");
  await openAs(page, 1, gift, "Buy and use");
  await button(page, "Buy and use").click();
  await page.getByLabel(/^Recipient/).fill(friend);
  await button(page, "Review").click();
  await expect(result).toContainText("receives");
  await expect(result).toContainText("0.0005 ETH in Market balance");
  await expect(result).not.toContainText("You receive");
  await capture(page, "expected-result");
  const before = await credit(friend);
  await button(page, "Confirm").click();
  await expect(page.locator("#trade-success")).toContainText("Purchased and used");
  expect((await credit(friend)) - before).toBe(parseEther("0.0005"));

  // A successful call that moves nothing says so.
  const quiet = await list("Approve an operator", market.address, "function setApprovalForAll(address operator, bool approved)",
    ["Beneficiary", "Number"], "0", "List Action");
  await openAs(page, 1, quiet, "Buy and use");
  await expect(warning).toHaveCount(0);
  await button(page, "Buy and use").click();
  await page.getByLabel("approved").selectOption("1");
  await button(page, "Review").click();
  if (ten) {
    // The setApprovalForAll call moves nothing, but in 1.0 the purchase pays the seller the
    // 0.0001 ETH price straight to their wallet, so the preview shows that one movement.
    await expect(result).toContainText("receives");
    await expect(result).toContainText("0.0001 ETH");
  } else {
    await expect(page.getByText("This moves no NFTs, coins or ETH to anyone.")).toBeVisible();
  }

  // The warning needs no wallet choice. Review still refuses the purchase.
  const broken = await list("Missing function", payments, "function mint(address to, uint256 quantity)",
    ["Beneficiary", "Units"], "0", "List anyway");
  await openAs(page, 1, broken, "Buy and use");
  await expect(warning).toBeVisible();
  await button(page, "Buy and use").click();
  await button(page, "Review").click();
  await expect(page.getByRole("alert").filter({ hasText: "rejected it" })).toBeVisible();
  await expect(button(page, "Confirm")).toHaveCount(0);
});

test("Sepolia setup · issue privately, list from Your Actions, edit and buy and use", async ({ page, baseURL, request }) => {
  test.skip(notForkRun, "Private fork only");
  const { pub, wallet, market, c, url } = await privateSepolia(baseURL, request);
  const accounts = await wallet.getAddresses();
  const seller = accounts[7]!, buyer = accounts[8]!;
  const credit = (owner: Address) => pub.readContract({
    address: getAddress(c.Payments.address), abi: native.nativePaymentsAbi, functionName: "creditOf", args: [owner],
  });
  const before = await Promise.all([credit(seller), credit(buyer)]);
  await inject(page, [seller, buyer], url);
  await openAs(page, 0, forkPrefix + "/create", "Review listing");
  await page.getByLabel("Action name").fill("Deposit on use");
  await page.getByLabel("Target contract").fill(getAddress(c.Payments.address));
  await page.getByLabel("Function declaration").fill("function depositFor(address to) payable");
  await page.getByLabel("Who decides this?").selectOption("Beneficiary");
  await page.getByLabel("Cost to use per unit (ETH)").fill("0.0005");
  await page.getByLabel("Set up first").check();
  await button(page, "Review Action").click();
  await button(page, "Create Action").click();
  const link = page.getByRole("link", { name: "View Action", exact: true });
  await expect(link).toBeVisible();
  const path = (await link.getAttribute("href"))!;
  const id = BigInt(path.split("/").at(-1)!);
  const ask = () => pub.readContract({ ...market, functionName: "askOf", args: [id, seller] });
  expect((await ask()).quantity).toBe(0n);
  await openAs(page, 0, forkPrefix + "/sell", "Your NFTs");
  await page.goto(forkPrefix + "/sell?tab=actions&localActor=0");
  await page.getByRole("link", { name: "List for sale", exact: true }).first().click();
  await expect.poll(() => new URL(page.url()).pathname).toBe(path);
  for (const price of ["0.0002", "0.0001"]) {
    if (price === "0.0001") await button(page, "Edit price").click();
    await page.getByLabel("Price (ETH)").fill(price);
    await button(page, "Review").click();
    await button(page, "Confirm").click();
    await expect(page.locator("#trade-success")).toContainText(price === "0.0001" ? "Listing updated" : "Listed for sale");
    expect((await ask()).price).toBe(parseEther(price));
  }
  const sellerWalletBefore = await pub.getBalance({ address: seller });
  const buyBlock = (await pub.getBlockNumber()) + 1n;
  await openAs(page, 1, path, "Buy and use");
  await button(page, "Buy and use").click();
  await button(page, "Review").click();
  await expect(page.getByText("0.0006 ETH", { exact: true }).first()).toBeVisible();
  await button(page, "Confirm").click();
  await expect(page.locator("#trade-success")).toContainText("Purchased and used");
  if (ten) {
    // 1.0 pays the seller's 0.0001 sale proceeds (plus any prior balance) to their wallet in the
    // buyer's purchase tx; nothing is left as credit. The buyer's use still deposits 0.0005 credit.
    expect(await credit(seller)).toBe(0n);
    const paid = await pub.getLogs({
      address: getAddress(c.Payments.address), fromBlock: buyBlock, toBlock: "latest",
      event: parseAbiItem("event Withdrawn(address indexed owner,address indexed recipient,uint256 amount)"),
      args: { owner: seller, recipient: seller }, strict: true,
    });
    expect(paid).toHaveLength(1);
    expect(paid[0]!.args.amount).toBe(before[0]! + parseEther("0.0001"));
    expect(getAddress((await pub.getTransaction({ hash: paid[0]!.transactionHash })).from)).toBe(buyer);
    expect(await pub.getBalance({ address: seller })).toBe(sellerWalletBefore + before[0]! + parseEther("0.0001"));
  } else {
    expect((await credit(seller)) - before[0]!).toBe(parseEther("0.0001"));
  }
  expect((await credit(buyer)) - before[1]!).toBe(parseEther("0.0005"));
  expect(await pub.readContract({ ...market, functionName: "totalSupply", args: [id] })).toBe(0n);
});
