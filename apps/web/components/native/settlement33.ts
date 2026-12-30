import type { native } from "@market/protocol";
import { matchingSignature } from "@/lib/actionInterface";

// Only the Sepolia example has this frame convention. Never infer it from an Action name.
const wrapper = "0x0495720fc02ae7f18d692ca82d0fda8dff827954";
const runtime = "0xab743789b96a0e5282037d9d85e29e24f201574f1515520e1eeb05b4f7db2eef";
export function settlement33({ id, issuer, spec }: native.NativeInspection) {
  if (id !== 630553693243336871095891484037878751368480438052n ||
      issuer.toLowerCase() !== wrapper || spec.target.toLowerCase() !== wrapper ||
      spec.policy.toLowerCase() !== wrapper || spec.targetHash !== runtime || spec.policyHash !== runtime ||
      spec.words[0]?.source !== 5 || spec.words[1]?.source !== 2) return;
  return matchingSignature(spec, ["function settle(uint256 frameHash, address holderAddress)"]);
}
