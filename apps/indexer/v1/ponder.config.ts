import { createConfig } from "ponder";
import { marketEvents, paymentEvents } from "@market/protocol/native-events";
import { payments, release, rpc, startBlock } from "./config";

const local = release.chainId === 31337;

export default createConfig({
  database: process.env.DATABASE_URL
    ? { kind: "postgres", connectionString: process.env.DATABASE_URL }
    : { kind: "pglite", directory: process.env.PGLITE_DIR ?? `.ponder/v1-${release.chainId}-${release.market}` },
  chains: {
    market: {
      id: release.chainId, rpc, pollingInterval: local ? 250 : 4000,
      maxRequestsPerSecond: local ? 1000 : 2, cacheRpcRequests: !local,
      ethGetLogsBlockRange: local ? undefined : 1200,
    },
  },
  contracts: {
    Market: { chain: "market", address: release.market, abi: marketEvents, startBlock },
    Payments: { chain: "market", address: payments, abi: paymentEvents, startBlock },
  },
  blocks: { head: { chain: "market", startBlock: "latest", interval: 1 } },
});
