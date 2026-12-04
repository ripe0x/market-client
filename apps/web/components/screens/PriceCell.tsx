import type { ApiOrder } from "@market/protocol";
import { PriceFigure } from "@/components/ui";
import { priceNow, pricingShort, pricingText } from "@/lib/orderDisplay";
import styles from "./PriceCell.module.css";

// Current price, with "↑ to 2.00" / "↓ to 0.80" under it while the price moves. The end time is in
// the tooltip.
export function PriceCell({ order, now }: { order: ApiOrder; now: bigint }) {
  const move = pricingShort(order, now);
  return (
    <span className={styles.cell} title={pricingText(order, now) ?? undefined}>
      <PriceFigure wei={priceNow(order, now)} round="up" />
      {move && <span className={styles.move}>{move}</span>}
    </span>
  );
}
