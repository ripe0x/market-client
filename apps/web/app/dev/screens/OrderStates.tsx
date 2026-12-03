"use client";

import type { ApiOrder } from "@market/protocol";
import { ActionBar, Figure, Notice, OrderFrame, OrderRow, StatusLine, Terms, Timeline, Head, type BarAction } from "@/components/order";
import { actionsFor, relationOf, specFor, stateOf } from "@/lib/orderModel";
import { priceNow } from "@/lib/orderDisplay";
import { verbLabel } from "@/lib/words";
import * as fx from "./fixtures";
import styles from "./dev.module.css";

const now = fx.NOW;
const V = fx.VIEWER as `0x${string}`;
const base = fx.DETAIL_ORDER;
const RESERVED: ApiOrder = { ...fx.POS_LISTINGS[0]!, kind: "reserved", owner: V, ownerExecutes: true, collectionName: "Artwork", tokenId: "7", priceNow: "100000000000000000" };

// The 4C states: same shell, a different tag, rung and sometimes a Notice.
const STATES: { title: string; order: ApiOrder; holds?: boolean; fact: string; notice?: [string, string] }[] = [
  { title: "4A · someone else's listing", order: base, fact: "Listed by 0x3a…1c40 · Mon" },
  { title: "4B · bought, yours to claim", order: { ...base, owner: V, status: "not_for_sale" }, fact: "In listing 0x6e…a3f2" },
  { title: "a · your live listing", order: { ...fx.POS_LISTINGS[0]!, owner: V }, fact: "2 offers · best 1.10 ETH" },
  { title: "b · offer for an NFT you hold", order: fx.OFFERS[0]!, holds: true, fact: "From 0x91…4e0c · 2 days left" },
  { title: "c · sale stopped", order: { ...base, status: "blocked" }, fact: "Listed by 0x3a…1c40", notice: ["Royalty above the owner's limit", "Driftlines now asks 7.5%. The limit is 5%."] },
  { title: "d · your listing expired", order: { ...fx.POS_LISTINGS[2]!, owner: V }, fact: "Listing expired 12 Nov" },
  { title: "e · not started", order: { ...base, status: "not_started" }, fact: "Listed by 0x05…6b00" },
  { title: "f · sold", order: { ...base, status: "sold", closedAt: Number(now) - 3600 }, fact: "Sold today for 0.72 ETH" },
  { title: "4H · reserved action you own", order: RESERVED, fact: "Only its owner can use it · until 20 Dec" },
];

const bar = (o: ApiOrder, holds?: boolean) => {
  const a = actionsFor(specFor(o.kind), relationOf(o, V, holds), stateOf(o, now), o);
  const b = (v?: string): BarAction | undefined => (v ? { label: verbLabel(v as never, o, now), onClick: () => {} } : undefined);
  const quietIs = (v?: string) => v === "buyActionsToken";
  const rest = [a.secondary, ...a.more].filter((v) => v && !quietIs(v));
  return {
    tag: a.tag,
    primary: b(a.primary),
    secondary: b(rest[0]),
    more: rest.slice(1).map((v) => b(v)!),
    quiet: [a.secondary, ...a.more].some(quietIs) ? b("buyActionsToken") : undefined,
  };
};

export function OrderStates() {
  return (
    <>
      <div className={styles.statesGrid}>
        {STATES.map(({ title, order: o, holds, fact, notice }) => {
          const { tag, ...actions } = bar(o, holds);
          const spec = specFor(o.kind);
          const yours = relationOf(o, V) === "owner";
          return (
            <div key={title}>
              <div className={styles.sectionLabel}>{title}</div>
              <OrderFrame noun={spec.noun} address={o.address} owner={o.owner} yours={yours}>
                <div className={styles.sub}>{o.collectionName}</div>
                <div className={styles.heading}>#{o.tokenId}</div>
                <StatusLine tag={tag} fact={fact} />
                {notice && <Notice label={notice[0]}>{notice[1]}</Notice>}
                <div className={styles.gap}>
                  <Figure wei={priceNow(o, now)} round="up" size="panel" move={o.kind === "reserved" ? "Once" : null} />
                </div>
                <ActionBar {...actions} />
              </OrderFrame>
            </div>
          );
        })}
      </div>

      <Head label="Waiting for you" aside="3" />
      <OrderRow identity="Driftlines #212" tag={{ weight: "waiting", text: "Yours to claim" }} where="Listing 0x6e…a3f2" fact="Bought the Actions token today for 1.42 ETH" action={{ label: "Claim #212" }} waiting />
      <OrderRow identity="Palette change · Artwork #7" tag={{ weight: "waiting", text: "Yours to use" }} where="Reserved action 0x3b…9d10" figure={<Figure wei={10n ** 17n} size="row" />} fact="Per use · expires 20 Dec" action={{ label: "Change palette" }} waiting />
      <OrderRow identity="Offer · any Low Tide" tag={{ weight: "waiting", text: "Yours to withdraw" }} where="Offer 0x2f…8a01" figure={<Figure wei={6n * 10n ** 17n} size="row" />} fact="Expired 12 Nov · bought 4 of 6" action={{ label: "Withdraw 0.60 ETH" }} waiting />
      <Head label="Listings" aside="1" />
      <OrderRow identity="Meridian #15" tag={{ weight: "yours", text: "Yours · Listed" }} where="Listing 0x44…b210" figure={<Figure wei={105n * 10n ** 16n} size="row" />} fact="Falling to 1.00 · Sat 14:00" action={{ label: "Change price" }} />

      <Head label="Terms" />
      <Terms keys={specFor("sale").terms} values={{ Owner: "You", Issuer: "0x3a…1c40", Royalty: "5% · limit 5%", Fee: "1%", Expires: "Never" }} />
      <Head label="History" />
      <Timeline
        now={now}
        events={[
          { kind: "Actions token sold", detail: "1.42 ETH · to you", time: Number(now) - 3600 },
          { kind: "Listed", detail: "by 0x3a…1c40", time: Number(now) - 4 * 86400 },
        ]}
      />
    </>
  );
}
