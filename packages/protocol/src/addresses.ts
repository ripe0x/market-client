import type { Address, Hex } from "viem";
import legacy from "../../../deployments/legacy-sepolia.json" with { type: "json" };
import rightsLocal from "../../../deployments/rights-local.json" with { type: "json" };
import rightsCandidate from "../../../deployments/rights-sepolia.json" with { type: "json" };
import actionsLocal from "../../../deployments/actions-local.json" with { type: "json" };
import actionsCandidate from "../../../deployments/actions-sepolia.json" with { type: "json" };
import ownedLocal from "../../../deployments/owned-local.json" with { type: "json" };
import ownedCandidate from "../../../deployments/owned-sepolia.json" with { type: "json" };
import salesLocal from "../../../deployments/sales-local.json" with { type: "json" };
import salesSepolia from "../../../deployments/sales-sepolia.json" with { type: "json" };
import scoresLocal from "../../../deployments/scores-local.json" with { type: "json" };
import scoresSepolia from "../../../deployments/scores-sepolia.json" with { type: "json" };
import scoresMainnet from "../../../deployments/scores-mainnet.json" with { type: "json" };

// legacy-v1 (order-only), rights-v1, actions-v1 (D513, Sepolia 2026-11-28), owned-v1 (D514,
// Sepolia 2026-12-01) and sales-v1 (D516, Sepolia 2026-12-01) are historical and kept loadable as
// evidence, but this client cannot operate them: their ABIs differ. scores-v1 (protocol a8d925b:
// D516 listings with D517 to D524) is current.
export type ReleaseId = "legacy-v1" | "rights-v1" | "actions-v1" | "owned-v1" | "sales-v1" | "scores-v1";

/** Every contract any manifest may name. The unified (actions-v1) client reads the first group;
 * the legacy/rights names stay so their manifests still load. */
export type ContractName =
  | "market" | "actions" | "orderImplementation" | "feeConfig"
  | "exchange" | "coveredNFTPurchase" | "reservedAction" | "acquireAndExecute" | "fillVerifier"
  | "actionsMetadata" | "actionsRenderer" | "scoreRenderer" | "scores"
  | "nftSale" | "nftBid" | "rightImplementation" | "rights";

export type Deployment = {
  chainId: number; name: string; releaseId: ReleaseId; deploymentId: string; protocolCommit: string;
  status: "candidate" | "deployed";
  market: Address; feeConfig: Address;
  // actions-v1
  actions?: Address; orderImplementation?: Address; exchange?: Address;
  coveredNFTPurchase?: Address; reservedAction?: Address; acquireAndExecute?: Address; fillVerifier?: Address;
  // scores-v1 periphery the client only links to (metadata, artwork)
  actionsMetadata?: Address; actionsRenderer?: Address; scoreRenderer?: Address; scores?: Address;
  // legacy / rights (not operated by new code)
  nftSale?: Address; nftBid?: Address; rightImplementation?: Address; rights?: Address;
  startBlock: bigint | null;
  codehash: Partial<Record<ContractName, Hex>>;
  explorer: string | null; rpcUrl: string;
};

export type DeploymentManifest = {
  schemaVersion: number; releaseId: string; chainId: number; name: string; protocolCommit: string;
  status: string; startBlock: string | null; contracts: Record<string, { address: string; codehash: string }>;
  relationships: Record<string, string>; rpcUrl: string; explorer: string | null;
};

export function fromManifest(m: DeploymentManifest): Deployment {
  const addresses = Object.fromEntries(Object.entries(m.contracts).map(([k, v]) => [k, v.address]));
  const codehash = Object.fromEntries(Object.entries(m.contracts).map(([k, v]) => [k, v.codehash]));
  return {
    ...m, ...addresses, codehash, releaseId: m.releaseId as ReleaseId, status: m.status as Deployment["status"],
    startBlock: m.startBlock === null ? null : BigInt(m.startBlock),
    deploymentId: `${m.chainId}:${m.releaseId}:${addresses.market?.toLowerCase() ?? "uncomputed"}`,
  } as unknown as Deployment;
}

/** Which release a chain uses by default. Local runs the current release; public Sepolia keeps its
 * historical legacy release unless a release id is selected. scores-v1 is deployed on Sepolia from
 * block 12,291,944 and on Ethereum mainnet, at the same addresses, from block 26,583,074. */
export function deploymentFor(chainId: number, releaseId?: string): Deployment {
  const id = releaseId ?? (chainId === 31337 || chainId === 1 ? "scores-v1" : "legacy-v1");
  if (id === "scores-v1") {
    if (chainId === 1) return fromManifest(scoresMainnet);
    if (chainId === 31337) return fromManifest(scoresLocal);
    if (chainId === 11155111) return fromManifest(scoresSepolia);
  }
  if (id === "sales-v1") {
    if (chainId === 31337) return fromManifest(salesLocal);
    if (chainId === 11155111) return fromManifest(salesSepolia);
  }
  if (id === "owned-v1") {
    if (chainId === 31337) return fromManifest(ownedLocal);
    if (chainId === 11155111) return fromManifest(ownedCandidate);
  }
  if (id === "actions-v1") {
    if (chainId === 31337) return fromManifest(actionsLocal);
    if (chainId === 11155111) return fromManifest(actionsCandidate);
  }
  if (id === "rights-v1") {
    if (chainId === 31337) return fromManifest(rightsLocal);
    if (chainId === 11155111) return fromManifest(rightsCandidate);
  }
  if (id === "legacy-v1" && chainId === 11155111) return fromManifest(legacy);
  throw new Error(`No ${id} deployment configured for chain ${chainId}`);
}

export const deployments: Record<number, Deployment> = { 31337: deploymentFor(31337), 11155111: deploymentFor(11155111) };
export const MULTICALL3: Address = "0xcA11bde05977b3631167028862bE2a173976CA11";
