import manifest from "../data/mainnet.json";
import type sepolia from "../public/docs/sepolia-1.1.0.json";
import { CHAIN_ID, RPC_URL_OVERRIDE } from "./env";

type Mainnet = typeof sepolia & { rehearsal: boolean };
const payoutEnabled = process.env.NEXT_PUBLIC_SELLER_PAYOUT === "1";
export const payout: Mainnet | undefined = payoutEnabled ? JSON.parse(process.env.NEXT_PUBLIC_PAYOUT_MANIFEST || "null") : undefined;
if (payoutEnabled && (!payout || payout.chainId !== CHAIN_ID || payout.version !== "1.0" ||
    payout.rehearsal !== false || payout.contracts.Market.address !== process.env.NEXT_PUBLIC_NATIVE_MARKET_ADDRESS ||
    payout.contracts.Market.runtimeHash !== process.env.NEXT_PUBLIC_NATIVE_MARKET_RUNTIME_HASH))
  throw new Error("Missing Market 1.0 deployment.");
const candidate: Partial<Mainnet> = payout ?? manifest;

// The production manifest is generated from the seven finalized deployment receipts.
// A local fork has chain ID 1 too. Its manifest can only power a read-only local build.
export const rehearsal = CHAIN_ID === 1 && candidate.rehearsal === true;
function selected(): Mainnet | undefined {
  if (CHAIN_ID !== 1 || !Object.keys(candidate).length) return;
  if (candidate.chainId !== 1 || candidate.network !== "mainnet" || candidate.version !== (payoutEnabled ? "1.0" : "1.1.0") ||
      typeof candidate.rehearsal !== "boolean" || !candidate.marketStartBlock ||
      candidate.marketStartBlock !== candidate.contracts?.Market?.blockNumber)
    throw new Error("Invalid Ethereum release.");
  if (rehearsal) {
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(RPC_URL_OVERRIDE ?? ""))
      throw new Error("Fork releases require a loopback RPC.");
  } else if (RPC_URL_OVERRIDE !== "https://mainnet.gateway.tenderly.co") {
    throw new Error("Unexpected Ethereum RPC.");
  }
  return candidate as Mainnet;
}

export const ethereum = selected();
