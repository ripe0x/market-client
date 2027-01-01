import { native } from "@market/protocol";
import { CHAIN_ID } from "./env";

/** The Market this build is configured for. */
export function deployment() {
  const d = native.nativeDeployment(
    process.env.NEXT_PUBLIC_NATIVE_MARKET_CHAIN_ID,
    process.env.NEXT_PUBLIC_NATIVE_MARKET_ADDRESS,
    process.env.NEXT_PUBLIC_NATIVE_MARKET_RUNTIME_HASH,
    {
      nftPolicy: native.optionalNativeIdentity(
        process.env.NEXT_PUBLIC_NATIVE_NFT_POLICY_ADDRESS,
        process.env.NEXT_PUBLIC_NATIVE_NFT_POLICY_RUNTIME_HASH,
      ),
      nftListings: native.optionalNativeIdentity(
        process.env.NEXT_PUBLIC_NATIVE_NFT_LISTINGS_ADDRESS,
        process.env.NEXT_PUBLIC_NATIVE_NFT_LISTINGS_RUNTIME_HASH,
      ),
    },
  );
  if (d.chainId !== CHAIN_ID) throw new Error("Market and wallet networks differ.");
  return process.env.NEXT_PUBLIC_SELLER_PAYOUT === "1" ? { ...d, sellerPayout: true } : d;
}
