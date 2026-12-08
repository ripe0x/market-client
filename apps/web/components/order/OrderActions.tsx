"use client";

import { useState } from "react";
import { useBalance } from "wagmi";
import type { Address } from "viem";
import { eth, type ApiOrder, type ErrorContext } from "@market/protocol";
import { FlowSheet, type FlowSpec } from "@/components/views/FlowSheet";
import type { Step as FlowStep } from "@/data/txflow";
import { buySteps, cancelAskSteps, cancelSteps, finalizeExpirySteps, releaseSteps, setAskSteps, topUpSteps, withdrawSurplusSteps } from "@/data/flows";
import { actionsFor, relationOf, specFor, stateOf, type Actions, type Verb } from "@/lib/orderModel";
import { buyMaxPrice, priceNow, remaining, scheduleOf } from "@/lib/orderDisplay";
import { verbLabel } from "@/lib/words";
import { ActionBar, StatusLine, type BarAction } from "./index";

/** Relation, state and ranked actions of an order for a viewer at `now`. */
export function useOrderModel(o: ApiOrder, viewer: Address | undefined, now: bigint, holdsMatch = false) {
  const spec = specFor(o.kind);
  const relation = relationOf(o, viewer, holdsMatch);
  const state = stateOf(o, now);
  return { spec, relation, state, actions: actionsFor(spec, relation, state, o) };
}

/** Status line and action bar for one order, each verb bound to its flow or page. */
export function OrderActions({
  order: o,
  viewer,
  now,
  holdsMatch,
  fact,
  statusFact,
  children,
  omit = [],
}: {
  order: ApiOrder;
  viewer: Address | undefined;
  now: bigint;
  holdsMatch?: boolean;
  /** One fact under the action bar. */
  fact?: React.ReactNode;
  /** The fact beside the relation tag. */
  statusFact?: React.ReactNode;
  /** The figure, drawn between the status line and the action bar (reading order, §3.3). */
  children?: React.ReactNode;
  /** Verbs the page draws itself, such as a reserved action's use panel. */
  omit?: Verb[];
}) {
  const { actions: all } = useOrderModel(o, viewer, now, holdsMatch);
  const actions = omit.length ? dropVerbs(all, omit) : all;
  const { bar, sheet } = useBoundActions(o, actions, viewer, now);
  return (
    <>
      <StatusLine tag={actions.tag} fact={statusFact} />
      {children}
      <ActionBar {...bar} fact={bar.fact ?? fact} />
      {sheet}
    </>
  );
}

/** Rank again without `omit`, keeping the ladder's order. */
const dropVerbs = (a: Actions, omit: Verb[]): Actions => {
  const rest = [a.primary, a.secondary, ...a.more].filter((v): v is Verb => !!v && !omit.includes(v));
  const primary = a.primary && !omit.includes(a.primary) ? a.primary : undefined;
  const others = rest.filter((v) => v !== primary);
  return { tag: a.tag, primary, secondary: others[0], more: others.slice(1) };
};

/** Bind ranked verbs to actions. "Buy the Actions token" leaves the bar for the quiet row (decision 3). */
export function useBoundActions(o: ApiOrder, a: Actions, viewer: Address | undefined, now: bigint) {
  const [open, setOpen] = useState<FlowSpec | null>(null);
  // A buy the viewer's ETH can't cover is disabled, and the bar's fact says so. Gas is not counted:
  // the wallet's own check still covers it.
  const balance = useBalance({ address: viewer, query: { enabled: !!viewer && o.kind === "sale", refetchInterval: 12_000 } }).data?.value;
  const short = balance !== undefined && o.kind === "sale" && !!(o.ask?.schedule ?? o.schedule) && balance < buyMaxPrice(scheduleOf(o), now);
  const bind = (v: Verb): BarAction => {
    const label = verbLabel(v, o, now);
    if (short && (v === "buy" || v === "buyActionsToken")) return { label, disabled: true };
    const to = flowFor(v, o, viewer, now, label);
    return typeof to === "string" ? { label, href: to } : { label, onClick: () => setOpen(to) };
  };
  const ranked = [a.primary, a.secondary, ...a.more].filter((v): v is Verb => !!v && v !== "buyActionsToken");
  const lead = a.primary && a.primary !== "buyActionsToken" ? a.primary : undefined;
  const rest = ranked.filter((v) => v !== lead);
  return {
    bar: {
      primary: lead ? bind(lead) : undefined,
      secondary: rest[0] ? bind(rest[0]) : undefined,
      more: rest.slice(1).map(bind),
      // Hidden for now (owner, 2026-12-04): buying only a listing's Actions token has no button.
      quiet: undefined,
      fact: short ? `Not enough ETH. Your wallet has ${eth(balance!)} ETH.` : undefined,
    },
    sheet: open && <FlowSheet {...open} onClose={() => setOpen(null)} />,
    bind,
  };
}

const ctxOf = (o: ApiOrder, owner: boolean): ErrorContext => ({
  kind: o.kind === "unknown" ? "action" : o.kind,
  owner,
  token: o.tokenId ? `#${o.tokenId}` : undefined,
});

/** A page to go to, or a flow to run in the sheet. */
function flowFor(v: Verb, o: ApiOrder, viewer: Address | undefined, now: bigint, label: string): string | FlowSpec {
  const owner = ctxOf(o, true);
  const steps = (s: FlowStep[], ctx = owner): FlowSpec => ({ title: label, ctaLabel: label, ctx, steps: s });
  const setAsk = (title: string): FlowSpec => ({
    title,
    ctaLabel: "Set the price",
    ctx: owner,
    amount: {
      suggested: priceNow(o, now),
      // A fixed price that holds until changed; the royalty limit stays what the listing had.
      build: (v) => setAskSteps(o, { startPrice: v, endPrice: v, startTime: now, endTime: now }, 0n, o.ask?.maxRoyaltyBps ?? o.maxRoyaltyBps ?? 0),
    },
  });
  switch (v) {
    case "buy": return steps(buySteps(o, 0n, true), ctxOf(o, false));
    case "buyActionsToken": return steps(buySteps(o, 0n, false), ctxOf(o, false));
    case "makeOffer": return `/c/${o.nft}/${o.tokenId}/offer`;
    case "accept": return `/c/${o.nft}/offers/${o.address}/sell`;
    case "use": return `/o/${o.address}#use`;
    case "claim":
    case "cancelOffer":
    case "cancel": return steps(cancelSteps(o));
    case "withdraw":
      return o.kind === "bid" || o.kind === "sale" ? steps(cancelSteps(o)) : steps([...finalizeExpirySteps(o), ...withdrawSurplusSteps(o, viewer!)]);
    case "unlist": return steps(cancelAskSteps(o));
    case "changePrice": return setAsk(label);
    case "listActionsToken": return setAsk(label);
    case "list": return `/sell`;
    case "release": return steps([...finalizeExpirySteps(o), ...releaseSteps(o, viewer!)]);
    case "addEth": {
      const need = priceNow(o, now) * BigInt(remaining(o)) - BigInt(o.balance);
      return { title: label, ctaLabel: label, ctx: owner, amount: { suggested: need > 0n ? need : 0n, build: (x) => topUpSteps(o, x) } };
    }
  }
}
