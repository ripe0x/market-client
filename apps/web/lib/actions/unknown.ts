import { endedTag, tag, type ActionSpec } from "../orderModel";

/** An action the app does not recognise: its frame, owner, terms and the core's own exits. */
export const unknown: ActionSpec = {
  kind: "unknown",
  noun: "Order",
  holds: "Whatever the order's balance shows",
  figure: null,
  terms: ["Owner", "Issuer", "Action", "Holds", "Expires"],
  timeline: ["Created", "Ended"],
  candidates(relation, state) {
    const owner = relation === "owner";
    if (state === "ended_with_asset")
      return owner ? { tag: tag("waiting", "Yours to withdraw"), waiting: "withdraw" } : { tag: tag("closed", "Ended") };
    if (state === "open" || state === "not_started" || state === "stopped" || state === "held")
      return owner ? { tag: tag("yours", "Yours"), quiet: ["cancel"] } : { tag: tag("closed", "Not for sale") };
    return { tag: endedTag(state) };
  },
};
