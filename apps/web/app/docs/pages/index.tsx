import { deploymentFor } from "@market/protocol";
import { DEPLOYMENT } from "@/lib/deployment";
import { C, Code, Note, Table, type Doc } from "../ui";
import type { NavGroup } from "../Sidebar";
import { concepts, overview, quickstart } from "./start";
import { clients, composing, indexing, targets, writingActions } from "./guides";
import { actionsToken, deployments as deploymentsBase, exchange, market, order, periphery, reserved, scores } from "./reference";

const CONTRACTS: [string, string][] = [
  ["Market", "market"],
  ["Actions", "actions"],
  ["Order implementation", "orderImplementation"],
  ["ExchangeAction", "exchange"],
  ["ReservedAction", "reservedAction"],
  ["FeeConfig", "feeConfig"],
  ["FillVerifier", "fillVerifier"],
  ["ActionsMetadata", "actionsMetadata"],
  ["ActionsRenderer", "actionsRenderer"],
  ["ScoreRenderer", "scoreRenderer"],
  ["Scores", "scores"],
];

type AnyDeployment = ReturnType<typeof deploymentFor>;
const MAINNET = deploymentFor(1, "scores-v1");

function contractTable(dep: AnyDeployment) {
  const d = dep as unknown as Record<string, string | undefined>;
  return (
    <Table
      head={["Contract", "Address", "Runtime code hash"]}
      rows={CONTRACTS.filter(([, k]) => d[k]).map(([name, k]) => [
        name,
        <C key="a">{d[k]}</C>,
        <C key="h">{(dep.codehash as Record<string, string | undefined>)[k] ?? "—"}</C>,
      ])}
    />
  );
}

const deployments: Doc = {
  ...deploymentsBase,
  sections: [
    {
      id: "mainnet",
      title: "Ethereum mainnet",
      body: (
        <>
          <p>
            Release <C>{MAINNET.releaseId}</C>, deployed 2026-12-07 from block <C>{String(MAINNET.startBlock)}</C>, protocol
            commit <C>{MAINNET.protocolCommit.slice(0, 10)}</C>. Sepolia runs the same code at the same addresses.
          </p>
          {contractTable(MAINNET)}
        </>
      ),
    },
    {
      id: "this-site",
      title: `This site: ${DEPLOYMENT.name}`,
      body: (
        <>
          <p>
            Release <C>{DEPLOYMENT.releaseId}</C>, chain id <C>{String(DEPLOYMENT.chainId)}</C>, {DEPLOYMENT.status}, from
            protocol commit <C>{DEPLOYMENT.protocolCommit.slice(0, 10)}</C>.
          </p>
          {contractTable(DEPLOYMENT)}
        </>
      ),
    },
    {
      id: "differences",
      title: "Changes since the D516 release",
      body: (
        <>
          <p>
            Mainnet and the Sepolia <C>scores-v1</C> release include all of these. The older Sepolia <C>sales-v1</C>
            release (D516) predates them:
          </p>
          <ul>
            <li>An executed order keeps its Actions token as a record (D517). In the D516 release it is burned.</li>
            <li>Actions.burn is limited to an Idle, Live order (cancel and expiry).</li>
            <li>Completing an execution emits ERC-4906 MetadataUpdate through Actions.executed.</li>
            <li>tokenURI keeps gas back for the built-in fallback; royaltyInfo caps at the price.</li>
            <li>
              ExchangeAction reads a nested sale&apos;s royalty from the underlying NFT, refuses a royalty paid to an
              order, and recovers an expired inner order&apos;s NFT on release.
            </li>
            <li>Scores and ScoreRenderer are new.</li>
            <li>
              An Actions token enters an order only as escrow at that order&apos;s activation; mints and moves to an order
              revert (D523). ExchangeAction delivers no NFT to an order (D522).
            </li>
            <li>Order.forwardSurplus sends an ended order&apos;s free ETH to a residual that is itself an order (D522).</li>
            <li>The views ownerExecutes and scopeOfReservation are removed.</li>
          </ul>
        </>
      ),
    },
    {
      id: "verify",
      title: "Verify before you call",
      body: (
        <>
          <p>Compare runtime code hashes with the table above, and check the links between contracts:</p>
          <Code lang="ts">{`const hash = keccak256(await publicClient.getCode({ address: market }));
await publicClient.readContract({ address: market, abi, functionName: "actions" });        // Actions
await publicClient.readContract({ address: exchange, abi, functionName: "market" });       // Market
await publicClient.readContract({ address: exchange, abi, functionName: "fees" });         // FeeConfig`}</Code>
          <p>
            Addresses are not shared across releases: never attach one release&apos;s ABI to another release&apos;s
            addresses.
          </p>
        </>
      ),
    },
  ],
};

/** Page order is reading order: the sidebar, the pager and the routes all follow it. */
export const DOCS: Doc[] = [
  overview,
  concepts,
  quickstart,
  market,
  order,
  actionsToken,
  exchange,
  reserved,
  periphery,
  scores,
  deployments,
  clients,
  indexing,
  composing,
  writingActions,
  targets,
];

export const NAV: NavGroup[] = DOCS.reduce<NavGroup[]>((groups, doc) => {
  const item = { href: doc.slug ? `/docs/${doc.slug}` : "/docs", title: doc.title };
  const last = groups[groups.length - 1];
  if (last?.group === doc.group) last.items.push(item);
  else groups.push({ group: doc.group, items: [item] });
  return groups;
}, []);
