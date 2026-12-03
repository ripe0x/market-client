import { eth } from "@market/protocol";
import styles from "./PriceFigure.module.css";

// Figure + unit pairing (STYLE_GUIDE §3): number Archivo 700, mono unit #7a7a7a baseline-aligned.
// `round` is "up" for amounts a user pays, "down" for amounts received (DECISIONS D20).
export function PriceFigure({
  wei,
  text,
  round = "down",
  size = "md",
  unit = "ETH",
  className,
}: {
  /** Amount in wei; omit when passing a preformatted `text`. */
  wei?: bigint;
  text?: string;
  round?: "up" | "down";
  /** sm: grid cards, md: table cells and rows, panel: an order panel, lg: the page price. */
  size?: "sm" | "md" | "panel" | "lg";
  unit?: string | null;
  className?: string;
}) {
  const value = text ?? (wei !== undefined ? eth(wei, round) : "—");
  return (
    <span className={`${styles.fig} ${styles[size]} ${className ?? ""}`}>
      <span className={styles.num}>{value}</span>
      {unit && <span className={styles.unit}>{unit}</span>}
    </span>
  );
}

/** Just the formatted amount text (no unit), for cells that place the unit separately. */
export function Amount({ wei, round = "down" }: { wei: bigint; round?: "up" | "down" }) {
  return <>{eth(wei, round)}</>;
}
