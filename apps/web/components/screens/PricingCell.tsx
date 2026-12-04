import type { ApiOrder } from "@market/protocol";
import { ProgressBar } from "@/components/ui";
import { pricingLines, pricingProgress } from "@/lib/orderDisplay";
import common from "./common.module.css";

// Pricing column: how the price moves, the bar of how far along it is, and when it starts or ends.
export function PricingCell({ order, now }: { order: Pick<ApiOrder, "schedule" | "ask">; now: bigint }) {
  const l = pricingLines(order, now);
  if (!l) return <span className={common.muted}>Fixed price</span>;
  return (
    <div className={common.pricing}>
      <span>{l.move}</span>
      <ProgressBar value={pricingProgress(order, now)} width={120} />
      <span className={common.muted}>{l.time}</span>
    </div>
  );
}
