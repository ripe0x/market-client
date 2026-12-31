import { native } from "@market/protocol";
import { custom, getAddress, http, isAddress, zeroAddress, type Transport } from "viem";

const addr = (value: string | undefined) => {
  if (!value || !isAddress(value) || value === zeroAddress) throw new Error("Missing or invalid V1 contract address");
  return getAddress(value);
};
export const release = native.nativeDeployment(
  process.env.NEXT_PUBLIC_NATIVE_MARKET_CHAIN_ID,
  process.env.NEXT_PUBLIC_NATIVE_MARKET_ADDRESS,
  process.env.NEXT_PUBLIC_NATIVE_MARKET_RUNTIME_HASH,
  { nftPolicy: native.optionalNativeIdentity(
    process.env.NEXT_PUBLIC_NATIVE_NFT_POLICY_ADDRESS,
    process.env.NEXT_PUBLIC_NATIVE_NFT_POLICY_RUNTIME_HASH,
  ) },
);
export const payments = addr(process.env.V1_PAYMENTS_ADDRESS);
export const startBlock = Number(process.env.PONDER_START_BLOCK || NaN);
if (!Number.isSafeInteger(startBlock) || startBlock < 0) throw new Error("Set PONDER_START_BLOCK to the Market creation block");
const fork = process.env.MARKET_MAINNET_FORK_RPC;
if (fork && (release.chainId !== 1 || process.env.CANDIDATE_RUN !== "1" || process.env.DATABASE_URL ||
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(fork) || process.env.DATABASE_SCHEMA !== "market_fork_" + startBlock))
  throw new Error("Fork indexing requires a separate loopback rehearsal");
export const rpc = release.chainId === 1 ? fork || "https://mainnet.gateway.tenderly.co"
  : process.env.PONDER_RPC_URL || (release.chainId === 31337 ? "http://127.0.0.1:18545" : "");
if (!rpc) throw new Error("Set PONDER_RPC_URL");

// Ponder 0.18 ignores maxRequestsPerSecond. Space actual mainnet reads,
// including setup, before the HTTP timeout starts. Ponder handles retries.
let next = 0;
export const transport: Transport = release.chainId !== 1 || fork ? http(rpc) : config => {
  const upstream = http(rpc, { retryCount: 0 })(config);
  return custom({
    async request(...args: Parameters<typeof upstream.request>) {
      const now = performance.now();
      const slot = Math.max(now, next);
      next = slot + 500;
      if (slot > now) await new Promise(resolve => setTimeout(resolve, slot - now));
      return upstream.request(...args);
    },
  })(config);
};
