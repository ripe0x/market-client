// A release build must have its own receipt-verified manifest and index.
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";

const [network, command, ...args] = process.argv.slice(2);
if (!["mainnet", "sepolia"].includes(network) || !command)
  throw new Error("Expected mainnet or sepolia and a build command.");
const eth = network === "mainnet";
const chainId = eth ? 1 : 11155111;
const read = file => JSON.parse(readFileSync(new URL("../apps/web/" + file, import.meta.url)));
const previous = read(eth ? "data/mainnet.json" : "public/docs/sepolia-1.1.0.json");
const release = read("public/docs/" + network + "-1.0.json");
const { marketStartBlock, contracts } = release;
if (release.network !== network || release.chainId !== chainId || release.version !== "1.0" ||
    release.rehearsal !== false || !Number.isSafeInteger(marketStartBlock) ||
    marketStartBlock <= previous.marketStartBlock || marketStartBlock !== contracts?.Market?.blockNumber ||
    release.contractRevision !== "8d1754c4e37c8b95b4efff033159e70daf86ac84")
  throw new Error("Missing finalized Market 1.0 deployment.");
const addresses = new Set();
for (const [name, old] of Object.entries(previous.contracts)) {
  const entry = contracts[name];
  if (!entry || !/^0x[0-9a-f]{40}$/i.test(entry.address) || addresses.has(entry.address.toLowerCase()) ||
      old.address.toLowerCase() === entry.address.toLowerCase() ||
      !/^0x[0-9a-f]{64}$/i.test(entry.runtimeHash) || !/^0x[0-9a-f]{64}$/i.test(entry.transactionHash) ||
      !Number.isSafeInteger(entry.blockNumber) || entry.blockNumber <= previous.marketStartBlock ||
      entry.abi !== old.abi.replace("/1.1.0/", "/1.0/"))
    throw new Error("Invalid Market 1.0 deployment entry: " + name);
  addresses.add(entry.address.toLowerCase());
}
const rpc = eth ? "https://mainnet.gateway.tenderly.co" : "https://gateway.tenderly.co/public/sepolia";
const schema = "market_" + chainId + "_" + marketStartBlock;
if (process.env.DATABASE_SCHEMA && process.env.DATABASE_SCHEMA !== schema)
  throw new Error("Use a dedicated index schema: " + schema);
const env = {
  ...process.env,
  NEXT_PUBLIC_DOCS_ONLY: "0", NEXT_PUBLIC_MARKET_V1: "1",
  NEXT_PUBLIC_SELLER_PAYOUT: "1", NEXT_PUBLIC_PAYOUT_MANIFEST: JSON.stringify(release),
  NEXT_PUBLIC_CHAIN_ID: String(chainId), NEXT_PUBLIC_NATIVE_MARKET_CHAIN_ID: String(chainId),
  NEXT_PUBLIC_RPC_URL: rpc, RPC_URL: rpc, PONDER_RPC_URL: rpc,
  NEXT_PUBLIC_INDEXER_URL: "/api/" + network, NEXT_PUBLIC_PREVIOUS_INDEXER_URL: "",
  // A Market 1.1.0 build of the Sepolia site with the paced index scan, at its permanent Netlify address.
  NEXT_PUBLIC_PREVIOUS_MARKET_URL: eth ? "" : "https://6b3817d32d6879e42c7645bc--ripe-market-sepolia.netlify.app",
  NEXT_PUBLIC_MARKET_DUAL: "0", NEXT_PUBLIC_COLLECTIONS: "", NEXT_PUBLIC_MARKET_RELEASE: "",
  NEXT_PUBLIC_SITE_URL: eth ? "https://market.ripe.wtf" : "https://sepolia.market.ripe.wtf",
  V1_PAYMENTS_ADDRESS: contracts.Payments.address, DATABASE_SCHEMA: schema,
  PONDER_START_BLOCK: String(marketStartBlock),
};
for (const [name, key] of Object.entries({ Market: "MARKET", NFTPolicy: "NFT_POLICY", NFTListings: "NFT_LISTINGS" })) {
  env["NEXT_PUBLIC_NATIVE_" + key + "_ADDRESS"] = contracts[name].address;
  env["NEXT_PUBLIC_NATIVE_" + key + "_RUNTIME_HASH"] = contracts[name].runtimeHash;
}
const child = spawn(command, args, { env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", code => process.exit(code ?? 1));
