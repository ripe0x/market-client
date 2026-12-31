import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";

// Both applications derive their configuration from one reviewed, receipt-bound file.
const release = JSON.parse(readFileSync(new URL("../apps/web/data/mainnet.json", import.meta.url), "utf8"));
const { chainId, contracts, marketStartBlock, rehearsal } = release;
if (release.network !== "mainnet" || chainId !== 1 || release.version !== "1.1.0" ||
    !Number.isSafeInteger(marketStartBlock) || marketStartBlock <= 0 ||
    contracts?.Market?.blockNumber !== marketStartBlock || typeof rehearsal !== "boolean")
  throw new Error("Missing verified Ethereum 1.1.0 release. Keep the site in docs-only mode.");
const reference = JSON.parse(readFileSync(new URL("../apps/web/public/docs/sepolia-1.1.0.json", import.meta.url)));
const addresses = new Set();
for (const [name, { abi }] of Object.entries(reference.contracts)) {
  const entry = contracts[name];
  if (!entry || entry.abi !== abi || !/^0x[0-9a-fA-F]{40}$/.test(entry.address) ||
      !/^0x[0-9a-fA-F]{64}$/.test(entry.runtimeHash) || !/^0x[0-9a-fA-F]{64}$/.test(entry.transactionHash) ||
      !Number.isSafeInteger(entry.blockNumber) || entry.blockNumber <= 0 || addresses.has(entry.address.toLowerCase()))
    throw new Error("Invalid Ethereum release identity for " + name);
  addresses.add(entry.address.toLowerCase());
}
const fork = process.env.MARKET_MAINNET_FORK_RPC;
const local = url => /^http:\/\/127\.0\.0\.1:\d+$/.test(url ?? "");
const index = process.env.MAINNET_INDEXER_URL;
const site = rehearsal ? process.env.WEB_ORIGIN : "https://market.ripe.wtf";
if (rehearsal) {
  if (process.env.CANDIDATE_RUN !== "1" || process.env.DATABASE_URL || process.env.NETLIFY ||
      !local(fork) || !local(index) || !local(site))
    throw new Error("Rehearsal requires a private loopback build without production services.");
} else if (fork || !index || (index !== "/api/mainnet" && (new URL(index).protocol !== "https:" || new URL(index).origin !== index))) {
  throw new Error("Provide MAINNET_INDEXER_URL as /api/mainnet or a public HTTPS origin.");
}
const rpc = rehearsal ? fork : "https://mainnet.gateway.tenderly.co";
const schema = rehearsal ? "market_fork_" + marketStartBlock : "market_eth_" + marketStartBlock;
if (process.env.DATABASE_SCHEMA && process.env.DATABASE_SCHEMA !== schema)
  throw new Error("Use a dedicated schema for this release: " + schema);

const env = {
  ...process.env,
  NEXT_PUBLIC_DOCS_ONLY: "0",
  NEXT_PUBLIC_MARKET_V1: "1",
  NEXT_PUBLIC_CHAIN_ID: "1",
  NEXT_PUBLIC_NATIVE_MARKET_CHAIN_ID: "1",
  NEXT_PUBLIC_RPC_URL: rpc,
  RPC_URL: rpc,
  NEXT_PUBLIC_INDEXER_URL: index,
  NEXT_PUBLIC_PREVIOUS_INDEXER_URL: "",
  NEXT_PUBLIC_MARKET_DUAL: "0",
  NEXT_PUBLIC_SITE_URL: site,
  NEXT_PUBLIC_COLLECTIONS: "",
  NEXT_PUBLIC_MARKET_RELEASE: "",
  WEB_ORIGIN: site,
  V1_PAYMENTS_ADDRESS: contracts.Payments.address,
  PONDER_START_BLOCK: String(marketStartBlock),
  PONDER_RPC_URL: rpc,
  DATABASE_SCHEMA: schema,
};
for (const [name, key] of Object.entries({ Market: "MARKET", NFTPolicy: "NFT_POLICY", NFTListings: "NFT_LISTINGS" })) {
  env["NEXT_PUBLIC_NATIVE_" + key + "_ADDRESS"] = contracts[name].address;
  env["NEXT_PUBLIC_NATIVE_" + key + "_RUNTIME_HASH"] = contracts[name].runtimeHash;
}
const [command, ...args] = process.argv.slice(2);
if (!command) throw new Error("Supply the web or indexer command.");
const child = spawn(command, args, { env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", code => process.exit(code ?? 1));
