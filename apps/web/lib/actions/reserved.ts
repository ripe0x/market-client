import { endedTag, tag, type ActionSpec, type Verb } from "../orderModel";

/** ReservedAction: one change a target reserved for this order. */
export const reserved: ActionSpec = {
  kind: "reserved",
  noun: "Reserved action",
  holds: "One change to a target, from the target",
  figure: "Price per use",
  terms: ["Owner", "Issuer", "Who can use", "Each use pays", "Holds", "Expires"],
  timeline: ["Created", "Actions token sold", "Used"],
  candidates(relation, state, { ownerExecutes }) {
    const owner = relation === "owner";
    switch (state) {
      case "open":
        if (owner)
          return ownerExecutes
            ? { tag: tag("waiting", "Yours to use"), waiting: "use", quiet: ["cancel"] }
            : { tag: tag("yours", "Yours"), main: "use", quiet: ["cancel"] };
        return ownerExecutes ? { tag: tag("closed", "Not for sale") } : { tag: tag("open", "Available"), main: "use" };
      case "ended_with_asset":
        return owner
          ? { tag: tag("waiting", "Yours to withdraw"), waiting: "withdraw", quiet: ["release"] }
          : { tag: tag("closed", "Ended") };
      case "ended":
        // Canceled or expired unused: the target still holds the reservation until it is released.
        return { tag: endedTag(state), ...(owner ? { quiet: ["release"] as Verb[] } : {}) };
      default:
        return { tag: endedTag(state) };
    }
  },
};
