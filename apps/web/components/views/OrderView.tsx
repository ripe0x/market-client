"use client";

import Link from "next/link";
import { useAccount } from "wagmi";
import type { Address as Addr } from "viem";
import { eth, pct, sameAddress, shortAddress, until, type ApiAccount, type ApiAccountEvent, type ApiOrder } from "@market/protocol";
import { Address } from "@/components/ui";
import { Loading, NotFound } from "@/components/screens";
import { ActionsTokenArt, Figure, Head, OrderFrame, Terms, Timeline, type TimelineEvent } from "@/components/order";
import { OrderActions, useOrderModel } from "@/components/order/OrderActions";
import { LagBanner } from "@/components/app/Trading";
import { ReservedUse } from "./ReservedView";
import { useHead, useIndexer } from "@/data/hooks";
import { paths } from "@/data/indexer";
import { deadlineOf, isChanging, pricingProgress, pricingText, priceNow, remaining, shortId } from "@/lib/orderDisplay";
import { EXPLORER } from "@/lib/deployment";
import styles from "./OrderView.module.css";

/** /o/[address]: any order, in the reading order (design pass §3.3). An unrecognised action still
 * gets its frame, owner, terms and the core's exits. */
export function OrderView({ address }: { address: Addr }) {
  const now = useHead();
  const { address: viewer } = useAccount();
  const q = useIndexer<ApiAccount>(paths.account(address));
  if (q.isLoading) return <Loading />;
  if (!q.data) return <NotFound title="No order at this address" />;
  return <OrderPanel o={q.data} viewer={viewer} now={now} />;
}

function OrderPanel({ o, viewer, now }: { o: ApiAccount; viewer: Addr | undefined; now: bigint }) {
  const { spec, relation, state, actions } = useOrderModel(o, viewer, now);
  // A live order shows its price; an ended one shows what it still holds, if anything.
  const live = state === "open" || state === "held" || state === "not_started" || state === "stopped";
  const usable = o.kind === "reserved" && actions.primary === "use";
  const you = (a: Addr) => (viewer && sameAddress(a, viewer) ? "You" : <Address value={a} account />);
  const what = o.tokenId
    ? o.anyToken
      ? `Any ${o.collectionName ?? "NFT"}`
      : `${o.collectionName ?? "NFT"} #${shortId(o.tokenId)}`
    : spec.noun;
  // Back to what the order is about: its NFT, its collection, or the ledger.
  const back = o.nft && o.tokenId && !o.anyToken
    ? { href: `/c/${o.nft}/${o.tokenId}`, label: what }
    : o.nft
      ? { href: `/c/${o.nft}`, label: o.collectionName ?? "Collection" }
      : { href: "/yours", label: "Yours" };
  const figure = !live
    ? BigInt(o.balance) > 0n ? BigInt(o.balance) : undefined
    : state === "held" ? undefined // bought and not for sale: no asking price applies
    : (o.kind === "sale" || o.kind === "bid") ? priceNow(o, now) : o.priceNow ? BigInt(o.priceNow) : undefined;
  return (
    <>
      <LagBanner />
      <div className={styles.wrap}>
        <Link className={styles.back} href={back.href}>← {back.label}</Link>
        <OrderFrame noun={spec.noun} address={o.address} owner={o.owner} yours={relation === "owner"}>
          {/* The page is the order's Actions token: its own name and art, never the held NFT's, with
              what it holds as a separate link (an Actions token is new to most people). */}
          <div className={styles.kicker}>Actions token</div>
          <h1 className={styles.title}>{`${spec.noun} ${shortAddress(o.address, 6, 4)}`}</h1>
          <ActionsTokenArt order={o.address} className={styles.art} link={false} />
          {o.nft && o.tokenId && (o.kind === "sale" || o.kind === "bid") && (
            <p className={styles.holds}>
              {o.kind === "bid" ? "For" : live ? "Holds" : "Held"}{" "}
              {o.anyToken ? what : <Link href={`/c/${o.nft}/${o.tokenId}`}>{what}</Link>}
            </p>
          )}
          <p className={styles.about}>
            {live
              ? `Whoever owns this Actions token owns the ${spec.noun.toLowerCase()}.`
              : `The ${spec.noun.toLowerCase()} has ended. This Actions token is kept as its record.`}{" "}
            <Link href="/faq">What is an Actions token?</Link>
          </p>
          <OrderActions
            order={o}
            viewer={viewer}
            now={now}
            statusFact={issuedFact(o, viewer)}
            fact={usable ? "The reserved action ends after one use." : undefined}
            omit={usable ? ["use"] : []}
          >
          {figure !== undefined && (
            <div className={styles.figure}>
              <Figure
                wei={figure}
                round={o.kind === "sale" ? "up" : "down"}
                size="panel"
                move={!live ? "Inside" : o.kind === "reserved" ? "Per use" : (o.kind === "sale" || o.kind === "bid") && isChanging(o) ? pricingText(o, now) : null}
                progress={live && (o.kind === "sale" || o.kind === "bid") && isChanging(o) ? pricingProgress(o, now) : undefined}
              />
            </div>
          )}
          {usable && (
            <div id="use">
              <ReservedUse order={o} />
            </div>
          )}
          </OrderActions>
        </OrderFrame>

        <Head label="Terms" />
        <Terms
          keys={spec.terms}
          values={{
            Owner: you(o.owner),
            Issuer: you(o.issuer),
            Royalty: o.maxRoyaltyBps !== undefined ? `limit ${pct(o.ask?.maxRoyaltyBps ?? o.maxRoyaltyBps)}` : undefined,
            Fee: o.feeBps !== undefined ? pct(o.feeBps) : undefined,
            For: o.kind === "bid" ? what : undefined,
            Bought: o.kind === "bid" ? `${o.executions ?? 0} of ${(o.executions ?? 0) + remaining(o)}` : undefined,
            Holds: BigInt(o.balance) > 0n ? `${eth(BigInt(o.balance))} ETH` : undefined,
            "Who can use": o.kind === "reserved" ? (o.ownerExecutes ? "Its owner" : "Anyone") : undefined,
            "Each use pays": o.kind === "reserved" && o.priceNow ? `${eth(BigInt(o.priceNow))} ETH` : undefined,
            Action: <Address value={o.action} explorer={EXPLORER} />,
            Expires: deadlineOf(o) === 0n ? "Never" : until(deadlineOf(o), now),
          }}
        />

        {o.credits.length > 0 && (
          <>
            <Head label="Credited" />
            <Terms
              keys={o.credits.map((c) => c.beneficiary)}
              values={Object.fromEntries(o.credits.map((c) => [c.beneficiary, `${eth(BigInt(c.amount))} ETH`]))}
            />
          </>
        )}

        {o.history.length > 0 && (
          <>
            <Head label="History" />
            <Timeline now={now} events={o.history.map((e) => toEvent(o, e, viewer))} />
          </>
        )}
      </div>
    </>
  );
}

/** "Issued by 0x3a…1c40" when someone else issued it; nothing when it is yours. */
function issuedFact(o: ApiOrder, viewer?: Addr) {
  if (viewer && sameAddress(o.issuer, viewer)) return undefined;
  const by = o.kind === "sale" ? "Listed by" : o.kind === "bid" ? "Offered by" : "Issued by";
  return (
    <>
      {by} <Address value={o.issuer} account />
    </>
  );
}

const LABEL: Record<string, Partial<Record<ApiOrder["kind"], string>> & { any: string }> = {
  activated: { sale: "Listed", bid: "Offered", any: "Created" },
  executed: { sale: "Sold", bid: "Accepted", reserved: "Used", any: "Used" },
  action_performed: { any: "Used" },
  canceled: { bid: "Canceled", any: "Canceled" },
  expired: { any: "Ended" },
  transfer: { any: "Actions token sent" },
  ask_set: { any: "Price changed" },
  ask_canceled: { any: "Unlisted" },
  claimed: { any: "Claimed" },
  credited: { any: "Credited" },
  credit_withdrawn: { any: "Payment withdrawn" },
  surplus_withdrawn: { any: "ETH withdrawn" },
  released: { any: "Released" },
};

function toEvent(o: ApiOrder, e: ApiAccountEvent, viewer?: Addr): TimelineEvent {
  const l = LABEL[e.kind];
  const kind = l ? (l[o.kind] ?? l.any) : e.kind.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  const who = (a: Addr) => (viewer && sameAddress(a, viewer) ? "you" : <Address value={a} account />);
  const to = e.to ?? e.recipient ?? e.beneficiary;
  const party = e.from && e.to ? <>{who(e.from)} → {who(e.to)}</> : to ? <>to {who(to)}</> : null;
  return {
    kind,
    time: e.timestamp,
    tx: e.tx,
    detail: (
      <>
        {e.amount && e.amount !== "0" ? `${eth(BigInt(e.amount))} ETH` : null}
        {e.amount && e.amount !== "0" && party ? " · " : null}
        {party}
      </>
    ),
  };
}
