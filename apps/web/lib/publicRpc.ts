import { BaseError, custom, http, HttpRequestError, RpcRequestError, TimeoutError, type Transport } from "viem";
import { native } from "@market/protocol";
import { backupRpcs } from "./env";

const reads = new Set([
  "eth_chainId", "eth_blockNumber", "eth_getBlockByNumber", "eth_getBlockByHash",
  "eth_getCode", "eth_getBalance", "eth_getLogs", "eth_getTransactionByHash",
  "eth_getTransactionReceipt", "eth_getTransactionCount", "eth_call", "eth_estimateGas",
  "eth_simulateV1", "eth_feeHistory", "eth_gasPrice", "eth_maxPriorityFeePerGas",
]);

export function publicRpc(chainId: number, url: string | undefined,
  options: { batch?: boolean; retryCount?: number; timeout?: number }): Transport {
  const urls = backupRpcs(chainId, url);
  if (!urls.length) return http(url, options);
  return config => {
    const base = { ...options, retryCount: 0 };
    const primary = http(url, base)(config);
    const backups = urls.map(endpoint => ({
      transport: http(endpoint, {
        ...base,
        batch: { batchSize: endpoint === "https://eth.drpc.org" ? 3 : 20 },
        methods: { include: [...reads] },
        fetchOptions: { credentials: "omit", redirect: "error" },
      })(config),
      network: undefined as Promise<unknown> | undefined,
      until: 0,
    }));
    let primaryUntil = 0;
    let reason: unknown;

    return custom({
      async request(...[args, opts]: Parameters<typeof primary.request>) {
        if (!reads.has(args.method)) return primary.request(args, opts);
        if (Date.now() >= primaryUntil) {
          try {
            return await primary.request(args, opts);
          } catch (error) {
            if (!native.throttled(error)) throw error;
            primaryUntil = Date.now() + 60_000;
            reason = error;
            for (const backup of backups) backup.network = undefined;
          }
        }
        // Only switch providers for throttling or an unavailable backup.
        // Preserve the exact block and parameters. Never retry a revert.
        for (const backup of backups) {
          if (Date.now() < backup.until) continue;
          try {
            const network = await (backup.network ??= backup.transport.request({ method: "eth_chainId" }));
            if (Number(network) !== chainId) throw new Error("Wrong network for the fallback RPC.");
            if (args.method === "eth_chainId") return network;
            return await backup.transport.request(args, opts);
          } catch (error) {
            const offline = error instanceof BaseError && error.walk(e =>
              e instanceof HttpRequestError || e instanceof TimeoutError ||
              (e instanceof RpcRequestError && (e.status ?? 0) >= 500));
            if (!offline && !native.throttled(error)) throw error;
            backup.network = undefined;
            // A failed connection to Sepolia's only fallback must not
            // suppress an immediate user retry. Keep rate-limit cooldowns.
            backup.until = backups.length === 1 && offline && !native.throttled(error)
              ? 0 : Date.now() + 15_000;
          }
        }
        primaryUntil = 0;
        throw reason;
      },
    }, { key: "market-" + chainId, name: "Market public reads", retryCount: 0 })(config);
  };
}
