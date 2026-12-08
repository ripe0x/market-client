import { deploymentFor } from "@market/protocol";

export const chainId = Number(process.env.PONDER_CHAIN_ID ?? 31337);
export const deployment = deploymentFor(chainId, process.env.PONDER_RELEASE_ID);

// This indexer build serves the owned-orders model where a listing sells its order's Actions token
// (scores-v1: D516 with D517 to D524). The historical legacy-v1, rights-v1, actions-v1, owned-v1 and
// sales-v1 releases use ABIs removed from @market/protocol and keep their own separately-deployed
// indexer at the old protocol commit; never point the new ABIs at their addresses.
if (deployment.releaseId !== "scores-v1") {
  throw new Error(
    `This indexer build only serves scores-v1; ${deployment.releaseId} has its own historical indexer. Set PONDER_RELEASE_ID=scores-v1.`,
  );
}

if (chainId !== 31337 && deployment.status !== "deployed") {
  throw new Error("A computed candidate cannot be indexed as a verified public deployment.");
}

if (chainId !== 31337 && (!process.env.DATABASE_SCHEMA || process.env.DATABASE_SCHEMA === "market_v1")) {
  throw new Error("The scores-v1 release requires its own DATABASE_SCHEMA; the legacy schema must remain intact.");
}
