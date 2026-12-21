import { injected } from "wagmi";
import { type AbiFunction, type Address, type EIP1193Provider, type Hex, keccak256 } from "viem";
import { CHAIN_ID, RPC_URL_OVERRIDE } from "./env";

import { permitted, type Fork } from "./machineDemo";

type Demo = {
  fork?: Fork;
  target: Address;
  targetHash: Hex;
  functions: AbiFunction[];
  listings: { label: string; address: Address }[];
  wallets: { name: string; address: Address }[];
  market: Address;
  payments: Address;
  paymentsHash: Hex;
};

// The private preview runs on a separate origin and has no access to extension wallets.
const config: Demo | undefined =
  process.env.NODE_ENV === "development" && CHAIN_ID === 31337 && process.env.NEXT_PUBLIC_LOCAL_DEMO
    ? JSON.parse(process.env.NEXT_PUBLIC_LOCAL_DEMO)
    : undefined;
const rpc = config?.fork ? "http://127.0.0.1:18546" : "http://127.0.0.1:18545";
const origin = config?.fork ? "http://127.0.0.1:3147" : "http://127.0.0.1:3146";
export const demo = RPC_URL_OVERRIDE === rpc ? config : undefined;
export const actorKey = "market-local-actor";

async function call(method: string, params: unknown[] = []) {
  if (!demo || location.origin !== origin || window.top !== window.self)
    throw new Error("Local preview only.");
  const response = await fetch(rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    redirect: "error",
    credentials: "omit",
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!response.ok) throw new Error("Anvil is unavailable.");
  const { result, error } = await response.json();
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return result;
}

// No keys, eth_sign, raw transactions, account injection or off-node fallback.
// The provider owns a fixed identity for this page lifetime. Switching wallets reloads the page.
export function localWallet(config: Demo) {
  const actor = typeof window === "undefined" ? null : sessionStorage.getItem(actorKey);
  const { address } = config.wallets.find((w) => w.address === actor) ?? config.wallets[0]!;
  async function verify() {
    const [version, chain, accounts, code, target, payments, info] = await Promise.all([
      call("web3_clientVersion"),
      call("eth_chainId"),
      call("eth_accounts"),
      call("eth_getCode", [config.market, "latest"]),
      call("eth_getCode", [config.target, "latest"]),
      call("eth_getCode", [config.payments, "latest"]),
      call("anvil_nodeInfo"),
    ]);
    const { fork } = config;
    if (fork) {
      const base = await call("eth_getBlockByNumber", ["0x" + fork.block.toString(16), false]);
      if (
        info.forkConfig?.forkUrl !== "https://mainnet.gateway.tenderly.co" ||
        info.forkConfig.forkBlockNumber !== fork.block ||
        base?.hash !== fork.hash
      )
        throw new Error("Local fork changed.");
      const contracts = [
        ...fork.machines,
        { target: fork.machine, targetHash: fork.machineHash },
        { target: fork.editions, targetHash: fork.editionsHash },
      ];
      await Promise.all(
        contracts.map(async ({ target, targetHash }) => {
          if (keccak256(await call("eth_getCode", [target, "latest"])) !== targetHash)
            throw new Error("Local contract changed.");
        }),
      );
    }
    if (
      !/^anvil\//i.test(version) ||
      chain !== "0x7a69" ||
      (!fork && info.forkConfig?.forkUrl) ||
      !accounts.includes(address.toLowerCase()) ||
      config.market.toLowerCase() !== process.env.NEXT_PUBLIC_NATIVE_MARKET_ADDRESS?.toLowerCase() ||
      keccak256(code) !== process.env.NEXT_PUBLIC_NATIVE_MARKET_RUNTIME_HASH ||
      keccak256(payments) !== config.paymentsHash ||
      keccak256(target) !== config.targetHash
    )
      throw new Error("Private demo chain changed.");
  }
  let ready = false;
  const provider = {
    async request({ method, params = [] }: { method: string; params?: unknown[] }) {
      if (method === "eth_accounts" || method === "eth_requestAccounts") {
        if (!ready) {
          await verify();
          ready = true;
        }
        return [address];
      }
      if (method === "eth_sendTransaction") {
        const tx = params[0] as { from: string; to: string };
        if (
          tx.from.toLowerCase() !== address.toLowerCase() ||
          (![config.market, config.payments].some((a) => a.toLowerCase() === tx.to.toLowerCase()) &&
            !(config.fork && permitted(config.fork, address, tx)))
        )
          throw new Error("This call is outside the local demo.");
        await verify();
      } else if (
        ![
          "eth_chainId",
          "eth_blockNumber",
          "eth_getBalance",
          "eth_getCode",
          "eth_estimateGas",
          "eth_getTransactionReceipt",
          "eth_call",
        ].includes(method)
      ) {
        throw Object.assign(new Error("Unsupported local wallet method"), { code: 4200 });
      }
      return call(method, params);
    },
    on() {},
    removeListener() {},
  } as EIP1193Provider;
  return injected({ shimDisconnect: false, target: { id: "market.anvil", name: "Local Anvil", provider } });
}
