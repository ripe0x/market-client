import type { native } from "@market/protocol";
import {
  getAddress, isAddressEqual, keccak256, maxUint256, parseAbi,
  toFunctionSelector, zeroAddress, type PublicClient,
} from "viem";

export const feeAbi = parseAbi([
  "function currentFee() view returns (uint16,address)",
  "function rateId() view returns (uint256)",
  "function market() view returns (address)",
  "event RateChanged(uint16 rate)",
  "event Withdrawn(address indexed owner,address indexed recipient,uint256 amount)",
]);

export const roleSignatures = {
  Income: "function withdraw(address to, uint256 amount)",
  Rate: "function setRate(uint16 next)",
};

type Identity = { address: string; runtimeHash: string };
type Roles = Record<"Income" | "Rate" | "FeePolicy" | "Payments", Identity>;
export type FeeRole = { name: "Income" | "Rate"; bps: number; otherId: bigint };

export const feePercent = (bps: number) => String(bps / 100) + "%";

// Parse decimal hundredths directly. Never round a requested rate.
export function feeInput(value: string) {
  const input = value.trim();
  const [whole, fraction = ""] = input.split(".");
  if (/^(?:[01](?:\.\d{0,2})?|\.\d{1,2})$/.test(input)) {
    const bps = BigInt(whole || "0") * 100n + BigInt(fraction.padEnd(2, "0"));
    if (bps <= 100n) return bps;
  }
  throw new Error("Enter a fee from 0% to 1% in steps of 0.01%.");
}

// Only the two units issued by the deployment's FeePolicy confer these rights.
// A reusable withdrawal against Payments can also be an unrelated voucher.
export function roleCandidate(contracts: Roles, { action, issuer, spec }: Pick<native.NativeInspection, "action" | "issuer" | "spec">) {
  const name = (["Income", "Rate"] as const).find(key => isAddressEqual(action, getAddress(contracts[key].address)));
  if (!name) return;
  const target = name === "Income" ? contracts.Payments : contracts.FeePolicy;
  const sources = name === "Income" ? [3, 5] : [5]; // Beneficiary + Number, or Number only.
  if (!isAddressEqual(issuer, getAddress(contracts.FeePolicy.address)) ||
      !isAddressEqual(spec.target, getAddress(target.address)) ||
      spec.targetHash.toLowerCase() !== target.runtimeHash.toLowerCase() ||
      spec.selector !== toFunctionSelector(roleSignatures[name]) ||
      spec.words.length !== sources.length || spec.words.some((word, i) => word.source !== sources[i]) ||
      spec.minNumber !== 0n || spec.maxNumber !== (name === "Rate" ? 100n : maxUint256) ||
      spec.policy !== zeroAddress || spec.supply !== 1n || spec.maxUnits !== 1n ||
      spec.consumable || spec.deadline || spec.valuePerUnit)
    throw new Error("The fee Action differs from the deployed terms.");
  return name;
}

export async function readFeeRole(
  pub: PublicClient,
  info: native.NativeInspection,
  contracts?: Roles,
): Promise<FeeRole | undefined> {
  if (!contracts) return;
  const name = roleCandidate(contracts, info);
  if (!name) return;
  const policy = { address: getAddress(contracts.FeePolicy.address), abi: feeAbi, blockNumber: info.blockNumber };
  const [actionCode, code, market, [bps, income], rateId] = await Promise.all([
    pub.getCode({ address: info.action, blockNumber: info.blockNumber }),
    pub.getCode({ address: policy.address, blockNumber: info.blockNumber }),
    pub.readContract({ ...policy, functionName: "market" }),
    pub.readContract({ ...policy, functionName: "currentFee" }),
    pub.readContract({ ...policy, functionName: "rateId" }),
  ]);
  if (!actionCode || keccak256(actionCode) !== contracts[name].runtimeHash.toLowerCase() ||
      !code || keccak256(code) !== contracts.FeePolicy.runtimeHash.toLowerCase() ||
      !isAddressEqual(info.market, market) || !isAddressEqual(income, getAddress(contracts.Income.address)) ||
      rateId !== BigInt(contracts.Rate.address) || bps > 100)
    throw new Error("Could not verify the current NFT fee and its Actions.");
  return { name, bps, otherId: name === "Income" ? rateId : BigInt(income) };
}
