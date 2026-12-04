import { eth, type ApiOrder } from "@market/protocol";
import { PriceFigure } from "@/components/ui";
import { cx } from "@/lib/cx";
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

/** Low price on the left, high on the right. The travelled part is white; the marker points the way
 * the price moves; an ended change is a white line with a stop at the price it holds. */
export function PriceTrack({ order, now, label }: { order: ApiOrder; now: bigint; label?: string | null }) {
  const t = priceTrack(order, now);
  if (!t) return null;
  const pct = (x: number) => `${x * 100}%`;
  const [a, b] = t.start < t.now ? [t.start, t.now] : [t.now, t.start];
  return (
    <span className={styles.track} role="img" aria-label={label ?? `${eth(t.low)} to ${eth(t.high)} ETH`}>
      <span className={cx(styles.end, t.down && styles.goal)}>{eth(t.low)}</span>
      <span className={styles.axis}>
        <span className={styles.travelled} style={{ left: pct(a), width: pct(b - a) }} />
        {t.phase === "ended" ? (
          <span className={styles.stop} style={{ left: pct(t.now) }} />
        ) : (
          <span className={cx(styles.marker, t.down ? styles.left : styles.right)} style={{ left: pct(t.now) }} />
        )}
      </span>
      <span className={cx(styles.end, !t.down && styles.goal)}>{eth(t.high)}</span>
    </span>
  );
}
