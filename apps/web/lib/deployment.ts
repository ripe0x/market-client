import { deploymentFor, sameAddress } from "@market/protocol";
import { getAddress, type Address } from "viem";
import { ARTWORK_ADDRESS, CHAIN_ID, RELEASE_ID } from "./env";

export const DEPLOYMENT = deploymentFor(CHAIN_ID, RELEASE_ID);
/** Every transaction and address link opens evm.now, whatever the deployment. evm.now serves
 * Ethereum mainnet only, so links from a testnet or local chain open hashes it does not know. */
export const EXPLORER = "https://evm.now";
export const CHAIN_NAME = DEPLOYMENT.name;

/** The local Artwork reserved-action example, from env or an additive manifest field; undefined in
 * production (the reserved-action screen then shows it is unavailable). */
export const ARTWORK: Address | undefined = (() => {
  const fromManifest = (DEPLOYMENT as unknown as { artwork?: string }).artwork;
  const raw = ARTWORK_ADDRESS ?? fromManifest;
  try { return raw ? getAddress(raw) : undefined; } catch { return undefined; }
})();

/**
 * True only when the selected release is the owned-order model whose listings sell their order's Actions token (scores-v1: D514 and D516 with D517 to D524). The legacy and
 * historical (rights-v1, actions-v1) manifests either lack `exchange` or expose an incompatible ABI,
 * so every owned-model code path guards on this: a non-owned selection never reaches owned-model
 * reads, builders or UI. `exchange` is present in owned-v1 too; the release id pins the operable one.
 */
export const IS_ACTIONS = DEPLOYMENT.releaseId === "scores-v1" && !!DEPLOYMENT.exchange;

/**
 * The canonical Actions ERC721. The indexer surfaces it in /api/collections, but it is not an
 * ordinary collection: its tokens are tradable orders, with a resale premium separate from the
 * price the underlying action charges, and its fills must never be aggregated into a collection's
 * stats. Browse and search filter it out with this; Actions tokens are shown through their own
 * action/resale views instead.
 */
export const isActionsCollection = (addr?: string | null): boolean =>
  IS_ACTIONS && !!addr && !!DEPLOYMENT.actions && sameAddress(addr, DEPLOYMENT.actions);
