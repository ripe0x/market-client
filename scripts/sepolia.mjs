import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";

// Existing processes stay on 1.0.0 unless explicitly migrated.
const version = process.env.MARKET_SEPOLIA_VERSION || "1.0.0";
if (!["1.0.0", "1.1.0"].includes(version)) throw new Error("Unknown Sepolia version");
const current = version === "1.1.0";
const file = current ? "sepolia-1.1.0.json" : "sepolia.json";
const manifest = JSON.parse(readFileSync(new URL("../apps/web/public/docs/" + file, import.meta.url)));
if (manifest.version !== version) throw new Error("Wrong Sepolia manifest");
if (current && process.env.DATABASE_URL && process.env.DATABASE_SCHEMA !== "market_sep_12438600")
  throw new Error("Use the separate market_sep_12438600 schema for 1.1.0");
if (process.env.DATABASE_SCHEMA === (current ? "market_sep_12363364" : "market_sep_12438600"))
  throw new Error("The selected schema belongs to another Market");
const { chainId, marketStartBlock, contracts } = manifest;
if (chainId !== 11155111 || marketStartBlock !== contracts.Market.blockNumber)
  throw new Error("Invalid Market Sepolia deployment");

const rpc = "https://gateway.tenderly.co/public/sepolia";
const previousIndex = "https://market-indexer-sepolia.fly.dev";
const env = {
  ...process.env,
  NEXT_PUBLIC_DOCS_ONLY: "0",
  NEXT_PUBLIC_MARKET_V1: "1",
  NEXT_PUBLIC_CHAIN_ID: String(chainId),
  NEXT_PUBLIC_NATIVE_MARKET_CHAIN_ID: String(chainId),
  NEXT_PUBLIC_RPC_URL: rpc,
  RPC_URL: rpc,
  NEXT_PUBLIC_INDEXER_URL: process.env.SEPOLIA_INDEXER_URL || (current ? "" : previousIndex),
  NEXT_PUBLIC_PREVIOUS_INDEXER_URL: previousIndex,
  NEXT_PUBLIC_MARKET_DUAL: current ? "1" : "0",
  NEXT_PUBLIC_SITE_URL: "https://sepolia.market.ripe.wtf",
  NEXT_PUBLIC_COLLECTIONS: "0xb278462F6d83d2d793b74E03583e6f69437e14f9",
  V1_PAYMENTS_ADDRESS: contracts.Payments.address,
  PONDER_START_BLOCK: String(marketStartBlock),
  PONDER_RPC_URL: rpc,
};
for (const [name, key] of Object.entries({ Market: "MARKET", NFTPolicy: "NFT_POLICY", NFTListings: "NFT_LISTINGS" })) {
  env["NEXT_PUBLIC_NATIVE_" + key + "_ADDRESS"] = contracts[name].address;
  env["NEXT_PUBLIC_NATIVE_" + key + "_RUNTIME_HASH"] = contracts[name].runtimeHash;
}
const [command, ...args] = process.argv.slice(2);
const child = spawn(command, args, { env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", code => process.exit(code ?? 1));
