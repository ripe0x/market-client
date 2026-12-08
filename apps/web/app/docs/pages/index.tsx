import { deploymentFor } from "@market/protocol";
import { EXPLORER } from "@/lib/deployment";
import { A, C, Table, type Doc } from "../ui";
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

const MAINNET = deploymentFor(1, "scores-v1") as unknown as Record<string, string | undefined> & { startBlock: string };

const deployments: Doc = {
  ...deploymentsBase,
  sections: [
    {
      id: "mainnet",
      title: "Ethereum mainnet",
      body: (
        <>
          <p>Deployed 2026-12-07, from block <C>{String(MAINNET.startBlock)}</C>.</p>
          <Table
            head={["Contract", "Address"]}
            rows={CONTRACTS.filter(([, k]) => MAINNET[k]).map(([name, k]) => [
              name,
              <A key="a" href={`${EXPLORER}/address/${MAINNET[k]}`}><C>{MAINNET[k]}</C></A>,
            ])}
          />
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
