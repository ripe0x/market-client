import { createPublicClient, type PublicClient } from "viem";
import { mainnet } from "viem/chains";
import { ethereum, rehearsal } from "@/lib/mainnet";
import { fromManifest } from "@/lib/marketRelease";
import { publicRpc } from "@/lib/publicRpc";
import { mainnetRpc } from "@/lib/env";

// Browser queries never supply a provider or deployment. The private rehearsal
// continues to read its loopback fork without calling this API.
export const ethereumDeployment = ethereum && !rehearsal ? fromManifest(ethereum) : undefined;
export const ethereumClient: PublicClient = createPublicClient({
  chain: mainnet,
  batch: { multicall: { batchSize: 8192 } },
  transport: publicRpc(1, mainnetRpc, { batch: true, timeout: 4500 }),
});
