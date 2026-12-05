import { eth, type ApiOrder } from "@market/protocol";
import { PriceFigure } from "@/components/ui";
import { expiresSoon, priceNow, pricingText, priceTrack } from "@/lib/orderDisplay";
import styles from "./PriceCell.module.css";

// Current price; under it, a moving price's track (low price, axis, high price) or a near expiry.
export function PriceCell({ order, now, size = "md" }: { order: ApiOrder; now: bigint; size?: "sm" | "md" }) {
  const expires = expiresSoon(order, now);
  const said = pricingText(order, now);
  return (
    <span className={styles.cell} title={said ?? undefined}>
      <PriceFigure wei={priceNow(order, now)} round="up" size={size} />
      <PriceTrack order={order} now={now} label={said} />
      {expires && <span className={styles.expires}>{expires}</span>}
    </span>
  );
}

/** Arrow, start price, track, end price. The track is white up to a tick at how far along the
 * change is; the end price, where it is heading, is white. */
export function PriceTrack({ order, now, label }: { order: ApiOrder; now: bigint; label?: string | null }) {
  const t = priceTrack(order, now);
  if (!t) return null;
  const at = `${t.at * 100}%`;
  return (
    <span className={styles.track} role="img" aria-label={label ?? `${eth(t.from)} to ${eth(t.to)} ETH`}>
      <span className={styles.arrow} aria-hidden>{t.down ? "↓" : "↑"}</span>
      <span className={styles.from}>{eth(t.from)}</span>
      <span className={styles.axis}>
        <span className={styles.travelled} style={{ width: at }} />
        <span className={styles.tick} style={{ left: at }} />
      </span>
      <span className={styles.to}>{eth(t.to)}</span>
    </span>
  );
}
