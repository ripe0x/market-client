import { demo, localWallet } from "./localDemo";
import { createConfig, http } from "wagmi";
import { mainnet, sepolia } from "wagmi/chains";
import { connectorsForWallets } from "@rainbow-me/rainbowkit";
import {
  injectedWallet,
  metaMaskWallet,
  coinbaseWallet,
  walletConnectWallet,
} from "@rainbow-me/rainbowkit/wallets";
import { defineChain, type Chain } from "viem";
import { deploymentFor } from "@market/protocol";
import { CHAIN_ID, RELEASE_ID, RPC_URL_OVERRIDE, WALLETCONNECT_PROJECT_ID } from "./env";

const rpcUrl = RPC_URL_OVERRIDE ?? deploymentFor(CHAIN_ID, RELEASE_ID).rpcUrl;

// Local Anvil has no viem chain preset; build one. Mainnet and Sepolia are the viem presets with the
// RPC pinned to Tenderly's public gateway (DECISIONS D31 — no other RPC providers).
const localAnvil = defineChain({
  id: 31337,
  name: "Local Anvil",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [rpcUrl] } },
});

const preset = [mainnet, sepolia].find((c) => c.id === CHAIN_ID);
export const chain: Chain = preset ? { ...preset, rpcUrls: { default: { http: [rpcUrl] } } } : localAnvil;

// Injected only until a WalletConnect project id is set (DECISIONS D32).
const hasWC = Boolean(WALLETCONNECT_PROJECT_ID);
const connectors = connectorsForWallets(
  [
    {
      groupName: "Wallets",
      wallets: hasWC
        ? [injectedWallet, metaMaskWallet, coinbaseWallet, walletConnectWallet]
        : [injectedWallet],
    },
  ],
  {
    appName: "Market",
    projectId: WALLETCONNECT_PROJECT_ID || "market-local",
  },
);

export const wagmiConfig = createConfig({
  chains: [chain],
  connectors: demo ? [localWallet(demo)] : connectors,
  multiInjectedProviderDiscovery: !demo,
  transports: { [chain.id]: http(rpcUrl, {
    batch: true,
    // Sepolia already polls. Avoid viem's burst of retries on a shared gateway.
    ...(CHAIN_ID === sepolia.id && rpcUrl === "https://gateway.tenderly.co/public/sepolia" ? { retryCount: 0 } : {}),
  }) },
  ssr: true,
});
