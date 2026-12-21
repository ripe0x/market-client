// Local-only TBAM fixture. No private keys, remote destinations or broadcast configuration.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  erc721Abi,
  getAddress,
  getContractAddress,
  encodeDeployData,
  encodeFunctionData,
  keccak256,
  parseEther,
} from "viem";
import { foundry as chain } from "viem/chains";
const [, , project, directory] = process.argv;
const file = resolve(directory, "machine.json");
const log = resolve(directory, "receipts.jsonl");
assert(!existsSync(file), "Already seeded");
const transport = http("http://127.0.0.1:18546", { retryCount: 0, fetchOptions: { redirect: "error" } });
const pub = createPublicClient({ chain, transport, cacheTime: 0, pollingInterval: 150 });
const wallet = createWalletClient({ chain, transport });
const rpc = (method, params = []) => pub.request({ method, params });
const block = 26679320;
const hash = "0x5c6295c8d9f3f317eaabb8abfd73a5b526235ec7e579fa2063571e89ca3f5a49";
const machine = getAddress("0xc392fbdc128bfc8e72cb78961922e1cedd777263");
const editions = getAddress("0x324c68bb517b43ca96bcabfb57ff90e1d5101152");
const machineHash = "0xaebb55280fe934ec019709d70b22198ef2fdac631cc79926a3bb03b0f4de1c2c";
const editionsHash = "0xa4c358eb019f32a222cf16e9feecf544373066c5b843ff2c94fbadf5d1ef06d9";
async function guard() {
  const info = await rpc("anvil_nodeInfo");
  assert.match(await rpc("web3_clientVersion"), /^anvil\//i);
  assert.equal(await pub.getChainId(), 31337);
  assert.equal(info.forkConfig.forkUrl, "https://mainnet.gateway.tenderly.co");
  assert.equal(info.forkConfig.forkBlockNumber, block);
  assert.equal((await pub.getBlock({ blockNumber: BigInt(block) })).hash, hash);
}
await guard();
const previous = existsSync(log)
  ? readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
  : [];
assert.equal(await pub.getBlockNumber(), BigInt(block + previous.length), "Use a fresh, dedicated fork");
const artifact = (name) =>
  JSON.parse(readFileSync(resolve(project, "out", name + ".sol", name + ".json"), "utf8"));
const settlement = artifact("MachineSettlement");
const marketArt = artifact("Market");
const tbam = [
  ...erc721Abi,
  ...parseAbi([
    "function calibrationRenderer() view returns(address)",
    "function calibrationSeed() view returns(bytes32)",
    "function mintBlockHash(uint256) view returns(bytes32)",
    "function isLocked(uint256) view returns(bool)",
    "function editions() view returns(address)",
  ]),
];
const read = (address, abi, functionName, args = []) =>
  pub.readContract({ address, abi, functionName, args });
const runtime = async (address) => {
  const code = await pub.getCode({ address });
  assert(code && code.length > 2);
  return keccak256(code);
};
assert.equal(await runtime(machine), machineHash);
assert.equal(await runtime(editions), editionsHash);
assert.equal(await read(machine, tbam, "editions"), editions);
const calibration = await read(await read(machine, tbam, "calibrationRenderer"), tbam, "calibrationSeed");
const accounts = await wallet.getAddresses();
const [deployer, , , , , a, , , , b] = accounts,
  collector = accounts[2];
for (const address of [deployer, collector, a, b]) {
  assert(!(await pub.getCode({ address })));
  assert.equal(
    await pub.getTransactionCount({ address }),
    previous.filter((tx) => tx.account === address).length,
  );
  assert((await pub.getBalance({ address })) > parseEther("1"));
}
let step = 0;
async function send(account, to, data) {
  const saved = previous[step++];
  const proof = { account, to: to ?? null, dataHash: keccak256(data) };
  let txHash;
  if (saved) {
    assert.deepEqual(saved, { ...proof, txHash: saved.txHash });
    txHash = saved.txHash;
  } else {
    await guard();
    assert.equal(await pub.getBlockNumber(), BigInt(block + step - 1));
    const nonce = await pub.getTransactionCount({ address: account, blockTag: "pending" });
    if (!to)
      assert(!(await pub.getCode({ address: getContractAddress({ from: account, nonce: BigInt(nonce) }) })));
    const tx = { account, to, data, value: 0n, nonce };
    const gas = await pub.estimateGas(tx);
    txHash = await wallet.sendTransaction({ ...tx, gas: (gas * 13n) / 10n });
    appendFileSync(log, JSON.stringify({ ...proof, txHash }) + "\n", { mode: 0o600 });
  }
  const receipt = await pub.waitForTransactionReceipt({ hash: txHash });
  assert.equal(receipt.status, "success");
  assert.equal(receipt.blockNumber, BigInt(block + step));
  assert.equal(getAddress(receipt.from), account);
  const actual = await pub.getTransaction({ hash: txHash });
  assert.equal(actual.value, 0n);
  assert.equal(actual.input, data);
  assert.equal(actual.to?.toLowerCase(), to?.toLowerCase());
  console.log(step, receipt.blockNumber, receipt.gasUsed, txHash);
  return receipt;
}
async function deploy(name, account, args = []) {
  const { abi, bytecode } = artifact(name);
  const receipt = await send(account, undefined, encodeDeployData({ abi, bytecode: bytecode.object, args }));
  const address = getAddress(receipt.contractAddress);
  await runtime(address);
  return address;
}
const renderer = await deploy("RepriseRenderer", deployer);
const metadata = await deploy("Metadata", deployer, [renderer]);
const market = await deploy("Market", deployer, [metadata]);
const marketBlock = block + step;
const payments = await read(market, marketArt.abi, "payments");
const marketHash = await runtime(market),
  paymentsHash = await runtime(payments);
const machines = [];
for (const tokenId of [3438, 3435]) {
  const id = BigInt(tokenId);
  const mintHash = await read(machine, tbam, "mintBlockHash", [id]);
  assert(!(await read(machine, tbam, "isLocked", [id])));
  // Only the real holder's one transfer is impersonated, on the isolated fork.
  const owner = previous[step]?.account ?? (await read(machine, tbam, "ownerOf", [id]));
  const code = await pub.getCode({ address: owner });
  assert(!code || /^0xef0100[0-9a-f]{40}$/i.test(code));
  assert(!accounts.includes(owner));
  const fresh = !previous[step];
  if (fresh) await rpc("anvil_impersonateAccount", [owner]);
  try {
    await send(
      owner,
      machine,
      encodeFunctionData({ abi: tbam, functionName: "transferFrom", args: [owner, collector, id] }),
    );
  } finally {
    if (fresh) await rpc("anvil_stopImpersonatingAccount", [owner]);
  }
  if (step >= previous.length) assert.equal(await read(machine, tbam, "ownerOf", [id]), collector);
  const target = await deploy("MachineSettlement", collector, [market, machine, id]);
  const targetHash = await runtime(target);
  await send(
    collector,
    machine,
    encodeFunctionData({ abi: tbam, functionName: "approve", args: [target, id] }),
  );
  if (step >= previous.length) assert.equal(await read(machine, tbam, "getApproved", [id]), target);
  await send(collector, target, encodeFunctionData({ abi: settlement.abi, functionName: "open" }));
  assert.equal(await read(machine, tbam, "ownerOf", [id]), target);
  const action = await read(target, settlement.abi, "action");
  const key = BigInt(action);
  assert.equal(await read(market, marketArt.abi, "actionOf", [key]), action);
  assert(await read(target, settlement.abi, "available", [action]));
  const spec = await read(action, artifact("Action").abi, "spec");
  assert.equal(spec.deadline, 0n);
  assert.equal(spec.supply, 1n);
  assert.equal(spec.targetHash, targetHash);
  assert.equal(spec.policy, target);
  const ask = parseEther("0.03");
  await send(
    collector,
    market,
    encodeFunctionData({ abi: marketArt.abi, functionName: "ask", args: [key, 1n, ask, ask] }),
  );
  const [seller, order] = await read(market, marketArt.abi, "bestAsk", [key]);
  assert.equal(seller, collector);
  assert.equal(order.price, ask);
  machines.push({ tokenId, target, targetHash, action, mintHash });
}
const manifest = {
  market,
  marketBlock,
  marketHash,
  payments,
  paymentsHash,
  target: machines[0].target,
  targetHash: machines[0].targetHash,
  functions: settlement.abi.filter((f) => f.name === "settle"),
  listings: machines.map(({ tokenId, action }) => ({ label: "Machine #" + tokenId, address: action })),
  wallets: [
    { name: "Buyer A", address: a },
    { name: "Buyer B", address: b },
    { name: "Collector", address: collector },
  ],
  fork: { block, hash, machine, machineHash, editions, editionsHash, calibration, machines },
};
writeFileSync(file, JSON.stringify(manifest, null, 2), { flag: "wx" });
console.log("Ready", file);
