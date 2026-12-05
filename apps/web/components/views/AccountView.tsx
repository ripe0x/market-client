"use client";

import Link from "next/link";
import { useAccount } from "wagmi";
import type { Address as Addr } from "viem";
import { eth, sameAddress, shortAddress, type ApiFill, type ApiPositions, type Page } from "@market/protocol";
import { Loading } from "@/components/screens";
import { Head, Timeline } from "@/components/order";
import { LagBanner } from "@/components/app/Trading";
import { useHead, useIndexer } from "@/data/hooks";
import { paths } from "@/data/indexer";
import { useEnsName } from "@/data/ens";
import { tokenLabel } from "@/lib/orderDisplay";
import { EXPLORER } from "@/lib/deployment";
import { Row } from "./YoursView";
import styles from "./YoursView.module.css";

/** /a/[address]: any address's orders and trades on this market, read-only. */
export function AccountView({ address }: { address: Addr }) {
  const now = useHead();
  const { address: viewer } = useAccount();
  const name = useEnsName(address);
  const positions = useIndexer<ApiPositions>(paths.positions(address)).data;
  const activity = useIndexer<Page<ApiFill>>(paths.activity(address)).data;
  if (!positions) return <Loading />;

  const groups = [
    { label: "Listings", rows: positions.listings },
    { label: "Offers", rows: positions.offers },
    { label: "Reserved actions", rows: positions.reserved ?? [] },
    { label: "Other orders", rows: positions.other ?? [] },
  ].filter((g) => g.rows.length);
  const trades = activity?.items ?? [];

  return (
    <>
      <LagBanner />
      <div className={styles.top}>
        <h1 className={styles.title}>{name ?? shortAddress(address)}</h1>
        <p className={styles.summary}>
          <a href={`${EXPLORER}/address/${address}`} target="_blank" rel="noopener noreferrer">
            {shortAddress(address, 6, 4)} ↗
          </a>
          {viewer && sameAddress(viewer, address) && (
            <>
              {" · "}
              <Link href="/yours">This is you</Link>
            </>
          )}
        </p>
      </div>

      {groups.length === 0 && trades.length === 0 && (
        <div className={styles.group}>
          <div className={styles.empty}>No orders or trades on this market.</div>
        </div>
      )}

      {groups.map((g) => (
        <div key={g.label} className={styles.group}>
          <Head label={g.label} aside={String(g.rows.length)} />
          {g.rows.map((o) => (
            <Row key={o.address} o={o} viewer={viewer} now={now} />
          ))}
        </div>
      ))}

      {trades.length > 0 && (
        <div className={styles.group}>
          <Head label="History" />
          <div className="gutter">
            <Timeline
              now={now}
              events={trades.map((f) => ({
                kind: `${sameAddress(f.buyer, address) ? "Bought" : "Sold"} ${tokenLabel(f)}`,
                detail: `${eth(BigInt(f.price))} ETH`,
                time: f.timestamp,
                tx: f.tx,
                href: `/c/${f.nft}/${f.tokenId}`,
              }))}
            />
          </div>
        </div>
      )}
    </>
  );
}
