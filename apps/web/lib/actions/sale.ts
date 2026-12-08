import { endedTag, tag, type ActionSpec } from "../orderModel";

/** ExchangeAction, sale side: a listing holding one NFT. */
export const sale: ActionSpec = {
  kind: "sale",
  noun: "Listing",
  holds: "One NFT",
  figure: "Asking price",
  terms: ["Owner", "Issuer", "Royalty", "Fee", "Holds", "Expires"],
  timeline: ["Listed", "Price changed", "Actions token sold", "Sold", "Claimed"],
  candidates(relation, state) {
    const owner = relation === "owner";
    switch (state) {
      case "open":
        return owner
          ? { tag: tag("yours", "Yours · Listed"), quiet: ["changePrice", "unlist", "claim"] }
          : { tag: tag("open", "For sale"), main: "buy", quiet: ["makeOffer", "buyActionsToken"] };
      case "not_started":
        return owner
          ? { tag: tag("yours", "Yours · Listed"), quiet: ["changePrice", "unlist", "claim"] }
          : { tag: tag("closed", "Starts"), quiet: ["makeOffer"] };
      case "held":
        return owner
          ? { tag: tag("waiting", "Yours to claim"), waiting: "claim", quiet: ["listActionsToken"] }
          : { tag: tag("closed", "Not for sale"), quiet: ["makeOffer"] };
      case "stopped":
        // Royalty above the owner's limit: nobody can buy, so the NFT inside is the owner's to claim.
        return owner
          ? { tag: tag("waiting", "Yours to claim"), waiting: "claim", quiet: ["changePrice"] }
          : { tag: tag("closed", "Sale stopped"), quiet: ["makeOffer"] };
      case "ended_with_asset":
        return owner ? { tag: tag("waiting", "Yours to claim"), waiting: "claim" } : { tag: tag("closed", "Ended") };
      default:
        return { tag: endedTag(state) };
    }
  },
};
