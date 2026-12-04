"use client";

import { useEffect, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { useAccount, usePublicClient } from "wagmi";
import type { Address as Addr } from "viem";
import { eth, erc721Abi, type ApiFill, type ApiOrder, type ApiPositions, type Page } from "@market/protocol";
import { ApprovalsRow, ConnectWallet, Loading } from "@/components/screens";
import { Address, Segmented } from "@/components/ui";
import { Figure, Head, OrderRow, Timeline } from "@/components/order";
import { useBoundActions, useOrderModel } from "@/components/order/OrderActions";
import { FlowSheet, type FlowSpec } from "./FlowSheet";
import { LagBanner } from "@/components/app/Trading";
import { useApi, useHead, useIndexer } from "@/data/hooks";
import { indexer, paths } from "@/data/indexer";
import { revokeAllSteps, withdrawCreditSteps } from "@/data/flows";
import { actionsFor, relationOf, specFor, stateOf } from "@/lib/orderModel";
import { isChanging, priceNow, pricingText, remaining, tokenLabel } from "@/lib/orderDisplay";
import { DEPLOYMENT, IS_ACTIONS } from "@/lib/deployment";
import { holdingCollections } from "@/lib/env";
import { verb } from "@/lib/words";
import { sameAddress, until } from "@market/protocol";
import { deadlineOf } from "@/lib/orderDisplay";
import styles from "./YoursView.module.css";

type View = "all" | "waiting" | "listings" | "offers" | "reserved" | "other";

const all = (p: ApiPositions): ApiOrder[] => [...p.listings, ...p.offers, ...(p.reserved ?? []), ...(p.other ?? [])];

const isWaiting = (o: ApiOrder, viewer: Addr, now: bigint) =>
  actionsFor(specFor(o.kind), relationOf(o, viewer), stateOf(o, now), o).tag.weight === "waiting";

/** Orders and credits waiting for the viewer, for the top bar count. */
export function useWaitingCount(): number {
  const { address } = useAccount();
  const now = useHead();
  const p = useIndexer<ApiPositions>(address ? paths.positions(address) : null, { refetch: 30_000 }).data;
  const offers = useOffersForYours(address, now);
  if (!address || !p) return 0;
  return all(p).filter((o) => isWaiting(o, address, now)).length + (p.credits ?? []).length + offers.length;
}

type Held = { nft: Addr; tokenId: string; collectionName: string | null };

/**
 * Decision 2: an offer on an NFT you hold is waiting for you. Holdings come from the wallet, offers
 * from each held collection's live offers. Each NFT takes its best offer; NFTs sharing a best offer
 * are one row, so a collection offer is one row however many NFTs it would take.
 */
export function useOffersForYours(address: Addr | undefined, now: bigint): { o: ApiOrder; held: Held[] }[] {
  const collections = useIndexer<{ address: Addr }[]>(paths.collections({})).data ?? [];
  const colQuery = holdingCollections(collections).slice(0, 50).map((a) => `collection=${a}`).join("&");
  const holdings = useApi<Held[]>(address && colQuery ? `/api/nfts/owned?owner=${address}&${colQuery}` : null).data ?? [];
  const offerLists = useQueries({
    queries: [...new Set(holdings.map((h) => h.nft))].map((nft) => ({
      queryKey: ["indexer", DEPLOYMENT.deploymentId, paths.offers(nft)],
      queryFn: () => indexer<ApiOrder[]>(paths.offers(nft)),
      refetchInterval: 12_000,
    })),
  });
  if (!address) return [];
  const offers = offerLists
    .flatMap((q) => q.data ?? [])
    .filter((o) => !sameAddress(o.owner, address) && stateOf(o, now) === "open")
    .sort((x, y) => (priceNow(y, now) > priceNow(x, now) ? 1 : -1));
  const rows = new Map<string, { o: ApiOrder; held: Held[] }>();
  for (const h of holdings) {
    const best = offers.find((o) => sameAddress(o.nft!, h.nft) && (o.anyToken || o.tokenId === h.tokenId));
    if (!best) continue;
    const row = rows.get(best.address) ?? { o: best, held: [] };
    row.held.push(h);
    rows.set(best.address, row);
  }
  return [...rows.values()];
}

/** /yours, the Ledger: waiting for you first, then everything yours by kind, in one row. */
export function YoursView() {
  const now = useHead();
  const { address } = useAccount();
  const pub = usePublicClient();
  const positions = useIndexer<ApiPositions>(address ? paths.positions(address) : null).data;
  const activity = useIndexer<Page<ApiFill>>(address ? paths.activity(address) : null).data;
  const collections = useIndexer<{ address: Addr; name: string | null }[]>(paths.collections({})).data ?? [];
  const [sheet, setSheet] = useState<FlowSpec | null>(null);
  const [view, setView] = useState<View>("all");

  const offersForYours = useOffersForYours(address, now);

  // Approve-all approvals granted to ExchangeAction for incoming offers, so they can be removed.
  const [approvals, setApprovals] = useState<{ nft: Addr; name: string | null }[]>([]);
  useEffect(() => {
    if (!pub || !address || !IS_ACTIONS || collections.length === 0) return;
    let live = true;
    Promise.all(
      collections.map(async (c) =>
        (await pub
          .readContract({ address: c.address, abi: erc721Abi, functionName: "isApprovedForAll", args: [address, DEPLOYMENT.exchange!] })
          .catch(() => false))
          ? { nft: c.address, name: c.name }
          : null,
      ),
    ).then((rows) => live && setApprovals(rows.filter((r): r is { nft: Addr; name: string | null } => !!r)));
    return () => {
      live = false;
    };
  }, [pub, address, collections]);

  if (!address) return <ConnectWallet to="see what's yours" />;
  if (!positions) return <Loading />;

  const orders = all(positions);
  const waiting = orders.filter((o) => isWaiting(o, address, now));
  const rest = (kind: ApiOrder["kind"]) => orders.filter((o) => o.kind === kind && !waiting.includes(o));
  const credits = positions.credits ?? [];
  const toWithdraw =
    waiting.filter((o) => o.kind !== "sale").reduce((s, o) => s + BigInt(o.balance), 0n) + credits.reduce((s, c) => s + BigInt(c.amount), 0n);
  const heldInOffers = positions.offers.filter((o) => o.owner.toLowerCase() === address.toLowerCase()).reduce((s, o) => s + BigInt(o.balance), 0n);
  const groups = [
    { view: "listings" as const, label: "Listings", rows: rest("sale") },
    { view: "offers" as const, label: "Offers", rows: rest("bid") },
    { view: "reserved" as const, label: "Reserved actions", rows: rest("reserved") },
    { view: "other" as const, label: "Other orders", rows: rest("unknown") },
  ];
  const count = waiting.length + credits.length + offersForYours.length;
  const show = (v: View) => view === "all" || view === v;

  return (
    <>
      <LagBanner />
      <div className={styles.top}>
        <h1 className={styles.title}>Yours</h1>
        <p className={styles.summary}>
          {[`${count} waiting for you`, ...groups.filter((g) => g.rows.length).map((g) => `${g.rows.length} ${g.label.toLowerCase()}`)].join(" · ")}
        </p>
        <div className={styles.stats}>
          <div>
            <div className="label">To withdraw</div>
            <Figure wei={toWithdraw} size="panel" />
          </div>
          <div>
            <div className="label">Held in your offers</div>
            <Figure wei={heldInOffers} size="panel" />
          </div>
        </div>
      </div>

      <Segmented<View>
        className={styles.tabs}
        aria-label="Show"
        value={view}
        onChange={setView}
        options={[
          { value: "all", label: "Everything" },
          { value: "waiting", label: `Waiting ${count}` },
          ...groups.filter((g) => g.rows.length).map((g) => ({ value: g.view, label: `${g.label} ${g.rows.length}` })),
        ]}
      />

      {show("waiting") && <div className={styles.group}>
        <Head label="Waiting for you" aside={String(count)} />
        {count === 0 && <div className={styles.empty}>Nothing is waiting for you.</div>}
        {waiting.map((o) => (
          <Row key={o.address} o={o} viewer={address} now={now} waiting />
        ))}
        {credits.map((c) => (
          <OrderRow
            key={c.order}
            identity={specFor(c.kind).noun}
            href={`/o/${c.order}`}
            tag={{ weight: "waiting", text: "Yours to withdraw" }}
            where={<>Credited to you by <Address value={c.order} /></>}
            figure={<Figure wei={BigInt(c.amount)} size="row" />}
            action={{
              label: verb.withdraw(BigInt(c.amount)),
              onClick: () =>
                setSheet({
                  title: verb.withdraw(BigInt(c.amount)),
                  ctaLabel: verb.withdraw(BigInt(c.amount)),
                  ctx: { kind: c.kind === "unknown" ? "action" : c.kind },
                  steps: withdrawCreditSteps({ address: c.order } as ApiOrder, address),
                }),
            }}
            waiting
          />
        ))}
        {offersForYours.map(({ o, held }) => (
          <OrderRow
            key={o.address}
            identity={o.anyToken ? `Offer · any ${o.collectionName ?? "NFT"}` : `${o.collectionName ?? "NFT"} #${o.tokenId}`}
            href={o.anyToken ? `/c/${o.nft}/offers` : `/c/${o.nft}/${o.tokenId}`}
            tag={{ weight: "waiting", text: "Offer for yours" }}
            where={held.length > 1 ? `You hold ${held.length} it takes` : "In your wallet"}
            figure={<Figure wei={priceNow(o, now)} size="row" />}
            fact={<>From <Address value={o.owner} account /> · {until(deadlineOf(o), now)}</>}
            action={{ label: verb.accept(priceNow(o, now)), href: `/c/${o.nft}/offers/${o.address}/sell` }}
            waiting
          />
        ))}
      </div>}

      {groups
        .filter((g) => g.rows.length && show(g.view))
        .map((g) => (
          <div key={g.label} className={styles.group}>
            <Head label={g.label} aside={String(g.rows.length)} />
            {g.rows.map((o) => (
              <Row key={o.address} o={o} viewer={address} now={now} />
            ))}
          </div>
        ))}

      {view === "all" && !!activity?.items.length && (
        <div className={styles.group}>
          <Head label="History" />
          <div className="gutter">
          <Timeline
            now={now}
            events={activity.items.map((f) => ({
              kind: f.buyer.toLowerCase() === address.toLowerCase() ? `Bought ${tokenLabel(f)}` : `Sold ${tokenLabel(f)}`,
              detail: `${eth(BigInt(f.price))} ETH`,
              time: f.timestamp,
              tx: f.tx,
              href: `/c/${f.nft}/${f.tokenId}`,
            }))}
          />
          </div>
        </div>
      )}

      <ApprovalsRow
        items={approvals.map((a) => ({
          label: `All ${a.name ?? "this collection"} NFTs, for offers`,
          onRemove: () =>
            setSheet({ title: "Remove approval", ctaLabel: `Remove approval for all ${a.name ?? "collection"}`, steps: revokeAllSteps(a.nft, a.name ?? "collection"), ctx: { kind: "bid" } }),
        }))}
      />
      {sheet && <FlowSheet {...sheet} onClose={() => setSheet(null)} />}
    </>
  );
}

export function Row({ o, viewer, now, waiting }: { o: ApiOrder; viewer: Addr | undefined; now: bigint; waiting?: boolean }) {
  const { spec, actions, state } = useOrderModel(o, viewer, now);
  const { bar, sheet } = useBoundActions(o, actions, viewer, now);
  const identity = o.tokenId ? (o.anyToken ? `${spec.noun} · any ${o.collectionName ?? "NFT"}` : tokenLabel(o)) : spec.noun;
  const ended = state === "ended_with_asset";
  const fig = ended
    ? o.kind === "sale" ? undefined : BigInt(o.balance)
    : o.kind === "sale" || o.kind === "bid" ? priceNow(o, now) : o.priceNow ? BigInt(o.priceNow) : undefined;
  const fact = ended
    ? o.kind === "sale" ? "The NFT is inside" : "Inside"
    : o.kind === "bid"
      ? `Bought ${o.executions ?? 0} of ${(o.executions ?? 0) + remaining(o)} · holds ${eth(BigInt(o.balance))} ETH`
      : o.kind === "sale" && isChanging(o)
        ? pricingText(o, now)
        : o.kind === "reserved"
          ? "Per use"
          : null;
  return (
    <>
      <OrderRow
        identity={identity}
        href={o.kind === "sale" && o.nft && o.tokenId ? `/c/${o.nft}/${o.tokenId}` : `/o/${o.address}`}
        tag={actions.tag}
        where={<>{spec.noun} <Address value={o.address} /></>}
        figure={fig !== undefined ? <Figure wei={fig} size="row" round={o.kind === "sale" ? "up" : "down"} /> : undefined}
        fact={fact}
        action={bar.primary ?? bar.secondary}
        waiting={waiting}
      />
      {sheet}
    </>
  );
}
