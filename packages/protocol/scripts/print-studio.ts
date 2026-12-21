// Seed an existing private V1 Anvil deployment. Never load a signer or accept a remote RPC.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  getAddress,
  getContractAddress,
  http,
  keccak256,
  parseAbi,
  parseEther,
  type AbiFunction,
  type Address,
  type Hex,
} from "viem";
import { foundry } from "viem/chains";
import { actions, native } from "../src/index";

const [deploymentFile, artifactFile, output] = process.argv.slice(2);
assert(
  deploymentFile && artifactFile && output && !existsSync(output),
  "Supply the V1 local manifest, PrintStudio artifact and an unused output path.",
);
const manifest = JSON.parse(readFileSync(deploymentFile, "utf8"));
const artifact = JSON.parse(readFileSync(artifactFile, "utf8"));
const { Market, Payments } = manifest.contracts;
assert.equal(manifest.chainId, 31337);
const d = native.nativeDeployment("31337", Market.address, Market.runtimeKeccak);
const transport = http("http://127.0.0.1:18545", { retryCount: 0, fetchOptions: { redirect: "error" } });
const pub = createPublicClient({ chain: foundry, transport, cacheTime: 0, pollingInterval: 150 });
const wallet = createWalletClient({ chain: foundry, transport });
const abi = parseAbi([
  "function artist() view returns(address)",
  "function open(address market)",
  "function market() view returns(address)",
  "function inkAction() view returns(address)",
  "function negativeAction() view returns(address)",
  "function printAction() view returns(address)",
]);
const accounts = await wallet.getAddresses();
const artist = accounts[2],
  first = accounts[5],
  second = accounts[9];
assert(artist && first && second && new Set([artist, first, second]).size === 3);
const runtime: Hex = artifact.deployedBytecode.object;
const creation: Hex = artifact.bytecode.object;
assert.match(runtime, /^0x[0-9a-f]+$/i);
assert.match(creation, /^0x[0-9a-f]+$/i);
const targetHash = keccak256(runtime);
const config = [
  {
    getter: "inkAction",
    fn: "setInk",
    label: "Ink",
    args: [actions.number(0n, 359n), actions.Holder],
    supply: 1n,
    maxUnits: 1n,
    consumable: false,
    price: "0.03",
  },
  {
    getter: "negativeAction",
    fn: "setNegative",
    label: "Negative",
    args: [actions.number(0n, 1n)],
    supply: 8n,
    maxUnits: 1n,
    consumable: true,
    price: "0.01",
  },
  {
    getter: "printAction",
    fn: "print",
    label: "Print",
    args: [actions.Beneficiary, actions.Units],
    supply: 24n,
    maxUnits: 4n,
    consumable: true,
    price: "0.005",
  },
] as const;
const functions = config.map(({ fn }) => {
  const item: AbiFunction = artifact.abi.find((v: AbiFunction) => v.type === "function" && v.name === fn);
  assert(item);
  return item;
});
const nonce = await pub.getTransactionCount({ address: artist });
const target = getContractAddress({ from: artist, nonce: BigInt(nonce) });
const studio = { address: target, abi };
const read = (functionName: Exclude<(typeof abi)[number]["name"], "open">) =>
  pub.readContract({ ...studio, functionName });
const payments = getAddress(Payments.address);
async function verifyNode() {
  assert.equal(await pub.getChainId(), 31337);
  assert.match(await pub.request({ method: "web3_clientVersion" }), /^anvil\//i);
  const info = await pub.request<{
    Method: "anvil_nodeInfo";
    Parameters: [];
    ReturnType: { forkConfig?: { forkUrl?: string } };
  }>({ method: "anvil_nodeInfo", params: [] });
  assert(!info.forkConfig?.forkUrl, "Use a standalone Anvil chain.");
  await native.nativeBlock(pub, d);
  assert.equal(
    await pub.readContract({ address: d.market, abi: native.nativeMarketAbi, functionName: "payments" }),
    payments,
  );
  assert.equal(keccak256((await pub.getCode({ address: payments }))!), Payments.runtimeKeccak);
}
await verifyNode();
for (const address of [artist, first, second]) {
  assert.equal(await pub.getCode({ address }), undefined);
  assert((await pub.getBalance({ address })) > parseEther("1"));
}
assert.equal(await pub.getCode({ address: target }), undefined);
async function send(n: number, data: Hex, to?: Address) {
  await verifyNode();
  const tx = { account: artist!, to, data, value: 0n, nonce: n };
  assert.equal(await pub.getTransactionCount({ address: artist!, blockTag: "pending" }), n);
  const gas = await pub.estimateGas(tx);
  const hash = await wallet.sendTransaction({ ...tx, gas: (gas * 12n) / 10n });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  assert.equal(receipt.status, "success");
  assert.equal(receipt.transactionHash, hash);
  assert.equal(getAddress(receipt.from), artist);
  assert.equal(receipt.to?.toLowerCase(), to?.toLowerCase());
  console.log(to ? "Open studio" : "Deploy studio", target, hash, receipt.gasUsed.toString(), "gas");
  return receipt;
}
const deployed = await send(nonce, creation);
assert.equal(getAddress(deployed.contractAddress!), target);
assert.equal(await pub.getCode({ address: target }), runtime);
assert.equal(await read("artist"), artist);
const open = encodeFunctionData({ abi, functionName: "open", args: [d.market] });
await pub.simulateContract({ ...studio, functionName: "open", args: [d.market], account: artist });
await send(nonce + 1, open, target);
assert.equal(await read("market"), d.market);
const listings = await Promise.all(
  config.map(async ({ getter, label, args, price, supply, maxUnits, consumable }, i) => {
    const address = await read(getter);
    const info = await native.inspectNativeAction(pub, d, BigInt(address), artist);
    const expected = actions.defineAction({
      fn: functions[i]!,
      args,
      target,
      targetHash,
      supply,
      maxUnits,
      consumable,
      surplusRecipient: artist,
    });
    assert(actions.sameTerms(info.spec, expected));
    assert.equal(info.issuer, target);
    assert.equal(info.balance, supply);
    assert.equal(info.ask[0], artist);
    assert.equal(info.ask[1].price, parseEther(price));
    assert.equal(info.ask[1].minNetPerUnit, parseEther(price));
    assert.equal(info.ask[1].quantity, supply);
    assert(info.live && info.availability === "unknown");
    return { label, address };
  }),
);
writeFileSync(
  output,
  JSON.stringify({
    market: d.market,
    payments,
    paymentsHash: Payments.runtimeKeccak,
    target,
    targetHash,
    functions,
    listings,
    wallets: [
      { name: "Buyer A", address: first },
      { name: "Buyer B", address: second },
      { name: "Artist", address: artist },
    ],
  }),
  { flag: "wx" },
);
console.log("Verified three grants, specs, balances and asks at", target);
