import { BaseError, custom, http, HttpRequestError, RpcRequestError, TimeoutError, type Transport } from "viem";
import { native } from "@market/protocol";
import { canUseBackup, publicNode } from "./env";

const reads = new Set([
  "eth_chainId", "eth_blockNumber", "eth_getBlockByNumber", "eth_getBlockByHash",
  "eth_getCode", "eth_getBalance", "eth_getLogs", "eth_getTransactionByHash",
  "eth_getTransactionReceipt", "eth_getTransactionCount", "eth_call", "eth_estimateGas",
  "eth_simulateV1", "eth_feeHistory", "eth_gasPrice", "eth_maxPriorityFeePerGas",
]);

export function publicRpc(chainId: number, url: string | undefined,
  options: { batch?: boolean; retryCount?: number; timeout?: number }): Transport {
  if (!canUseBackup(chainId, url)) return http(url, options);
  return config => {
    const base = { ...options, retryCount: 0 };
    const primary = http(url, base)(config);
    const backup = http(publicNode, {
      ...base, batch: { batchSize: 20 }, methods: { include: [...reads] },
      fetchOptions: { credentials: "omit", redirect: "error" },
    })(config);
    let fallback: { until: number; reason: unknown; network: Promise<unknown> } | undefined;

    return custom({
      async request(...[args, opts]: Parameters<typeof primary.request>) {
        if (!reads.has(args.method)) return primary.request(args, opts);
        if (!fallback || Date.now() >= fallback.until) {
          try {
            return await primary.request(args, opts);
          } catch (error) {
            if (!native.throttled(error)) throw error;
            // Coalesce simultaneous failures and stop probing on every contract read.
            if (!fallback || Date.now() >= fallback.until) {
              fallback = {
                until: Date.now() + 60_000,
                reason: error,
                network: backup.request({ method: "eth_chainId" }),
              };
            }
          }
        }
        // A limit can hit midway through a block-pinned read. Verify the new
        // provider first, then pass the original method and parameters unchanged.
        const active = fallback;
        try {
          const network = await active.network;
          if (Number(network) !== chainId) throw new Error("Wrong network for the Sepolia fallback.");
          if (args.method === "eth_chainId") return network;
          return await backup.request(args, opts);
        } catch (error) {
          // Keep the indexed, read-only view when both providers are unavailable.
          // Contract errors and network identity failures must still surface.
          const offline = error instanceof BaseError && error.walk(e =>
            e instanceof HttpRequestError || e instanceof TimeoutError ||
            (e instanceof RpcRequestError && (e.status ?? 0) >= 500));
          if (!offline && !native.throttled(error)) throw error;
          if (fallback === active) fallback = undefined;
          throw active.reason;
        }
      },
    }, { key: "sepolia", name: "Sepolia public RPC", retryCount: 0 })(config);
  };
}
