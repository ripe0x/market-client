import { encodeFunctionData, parseAbi, type Address, type Hex } from "viem";

export type Machine = { tokenId: number; action: Address; target: Address; targetHash: Hex; mintHash: Hex };
export type Fork = {
  block: number;
  hash: Hex;
  machine: Address;
  machineHash: Hex;
  editions: Address;
  editionsHash: Hex;
  calibration: Hex;
  machines: Machine[];
};
export const machineAbi = parseAbi([
  "function isLocked(uint256) view returns(bool)",
  "function lockBlockHash(uint256) view returns(bytes32)",
  "function lockBlockNumber(uint256) view returns(uint64)",
  "function ownerOf(uint256) view returns(address)",
  "function frameBlock(uint256) view returns(uint256)",
  "function settler() view returns(address)",
  "function depositor() view returns(address)",
  "function editionClaimed() view returns(bool)",
  "function originalClaimed() view returns(bool)",
  "function income() view returns(uint256)",
  "function getEditionInfo(uint256) view returns(address,uint64,bool,uint256,uint256)",
  "function claimEdition(address)",
  "function claimOriginal(address)",
  "function mintEdition(uint256,uint256) payable",
]);
export function permitted(fork: Fork, from: Address, tx: { to: string; data?: string; value?: Hex }) {
  const same = (a: Address) => a.toLowerCase() === tx.to.toLowerCase();
  const value = BigInt(tx.value ?? 0);
  if (same(fork.editions))
    return (
      value <= 10n ** 16n &&
      fork.machines.some(
        (m) =>
          tx.data ===
          encodeFunctionData({ abi: machineAbi, functionName: "mintEdition", args: [BigInt(m.tokenId), 1n] }),
      )
    );
  return (
    value === 0n &&
    fork.machines.some((m) => same(m.target)) &&
    (["claimEdition", "claimOriginal"] as const).some(
      (functionName) => tx.data === encodeFunctionData({ abi: machineAbi, functionName, args: [from] }),
    )
  );
}
