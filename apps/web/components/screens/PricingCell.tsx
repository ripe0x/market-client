import type { ApiOrder } from "@market/protocol";
import { pricingText } from "@/lib/orderDisplay";
import common from "./common.module.css";

// Pricing column, beside the current price: where a changing price goes and by when, else "Fixed".
export function PricingCell({ order, now }: { order: Pick<ApiOrder, "schedule" | "ask">; now: bigint }) {
  const t = pricingText(order, now);
  return t ? <span>{t}</span> : <span className={common.muted}>Fixed</span>;
}
