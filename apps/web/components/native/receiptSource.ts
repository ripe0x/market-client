import type { native } from "@market/protocol";
import { isAddressEqual } from "viem";

// A generic transferFrom, an issuer title or an NFT mentioned in calldata
// cannot establish that this Market's NFT delivery policy governed the call.
export function deliveryNftId(d: native.NativeDeployment, spec: native.NativeSpec) {
  const policy = d.nftPolicy;
  const id = spec.words[2];
  return policy &&
    isAddressEqual(spec.policy, policy.address) &&
    spec.policyHash.toLowerCase() === policy.runtimeHash.toLowerCase() &&
    spec.selector === "0x23b872dd" &&
    !spec.deadline &&
    spec.words.length === 3 &&
    spec.words[0]?.source === 1 &&
    spec.words[1]?.source === 3 &&
    id?.source === 0
    ? BigInt(id.value)
    : undefined;
}
