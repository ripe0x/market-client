import Link from "next/link";
import type { ApiOrder } from "@market/protocol";
import { TokenMedia } from "@/components/ui";
import styles from "./ListingsGrid.module.css";
import { PriceCell } from "./PriceCell";

// Screen 01 grid view (README): square media cards with 1px gutters.
export function ListingsGrid({
  orders,
  now,
}: {
  orders: ApiOrder[];
  now: bigint;
}) {
  return (
    <div className={styles.grid}>
      {orders.map((o) => {
        const href = `/c/${o.nft}/${o.tokenId}`;
        return (
          <Link key={o.address} href={href} className={styles.card}>
            <TokenMedia nft={o.nft} tokenId={o.tokenId} alt="" />
            <div className={styles.name}>
              {o.collectionName ?? "Collection"} <span className={styles.id}>#{o.tokenId}</span>
            </div>
            <div className={styles.price}>
              <PriceCell order={o} now={now} size="sm" />
            </div>
          </Link>
        );
      })}
    </div>
  );
}
