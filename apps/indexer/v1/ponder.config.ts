import { createConfig } from "ponder";
import { marketEvents, paymentEvents } from "@market/protocol/native-events";
import { payments, release, rpc, startBlock, transport } from "./config";

const local = release.chainId === 31337;

const ethereum = release.chainId === 1 && !process.env.MARKET_MAINNET_FORK_RPC;
if (ethereum && process.env.FLY_APP_NAME && !process.env.DATABASE_URL)
  throw new Error("Attach the dedicated Ethereum database before starting the indexer.");

export default createConfig({
  database: process.env.DATABASE_URL
    ? { kind: "postgres", connectionString: process.env.DATABASE_URL, poolConfig: ethereum ? { max: 8 } : {} }
    : { kind: "pglite", directory: process.env.PGLITE_DIR ?? `.ponder/v1-${release.chainId}-${release.market}` },
  chains: {
    market: {
      id: release.chainId, rpc: ethereum ? transport : rpc, pollingInterval: local ? 250 : ethereum ? 8000 : 4000,
      cacheRpcRequests: !local,
      ethGetLogsBlockRange: local ? undefined : 1200,
    },
  },
  contracts: {
    Market: { chain: "market", address: release.market, abi: marketEvents, startBlock },
    Payments: { chain: "market", address: payments, abi: paymentEvents, startBlock },
  },
  blocks: { head: { chain: "market", startBlock: "latest", interval: 1 } },
});
