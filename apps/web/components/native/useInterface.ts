import { demo } from "@/lib/localDemo";
import { useQuery } from "@tanstack/react-query";
import { getAddress, isAddress, zeroAddress, type Hex } from "viem";
import { functionsFromAbi } from "@/lib/actionInterface";
import { CHAIN_ID } from "@/lib/env";
import { releases } from "@/lib/marketRelease";

type ContractInterface = { runtimeHash: Hex; signatures: string[]; source: string };

export function useInterface(target?: string) {
  const address = target && isAddress(target.trim()) ? getAddress(target.trim()) : undefined;
  const local = address && demo && (demo.fork?.machines.find(m => m.target === address) ??
    (demo.target === address ? demo : undefined));
  return useQuery({
    queryKey: ["contract-abi", CHAIN_ID, address],
    enabled: !!address && address !== zeroAddress && (!!local || CHAIN_ID === 1 || CHAIN_ID === 11155111),
    staleTime: 3_600_000,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }): Promise<ContractInterface> => {
      if (local) return {
        runtimeHash: local.targetHash, signatures: functionsFromAbi(demo!.functions), source: "Local ABI",
      };
      const published =
        releases.filter(m => CHAIN_ID === m.chainId).flatMap(m => Object.values(m.contracts)).find(
          (entry) => entry.address.toLowerCase() === address!.toLowerCase(),
        );
      if (published) {
        const response = await fetch(published.abi, { signal });
        if (!response.ok) throw new Error("Published ABI unavailable.");
        return {
          runtimeHash: published.runtimeHash as Hex,
          signatures: functionsFromAbi(await response.json()),
          source: "Market ABI",
        };
      }
      const response = await fetch("/api/contract-abi?target=" + address, { signal });
      if (!response.ok) throw new Error("Contract ABI unavailable.");
      return { ...(await response.json()), source: "Sourcify ABI" };
    },
  });
}
