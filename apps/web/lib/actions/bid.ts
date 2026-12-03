import { endedTag, tag, type ActionSpec } from "../orderModel";

/** ExchangeAction, bid side: an offer holding ETH for up to N NFTs. */
export const bid: ActionSpec = {
  kind: "bid",
  noun: "Offer",
  holds: "ETH for up to N NFTs",
  figure: "Price per NFT",
  terms: ["Owner", "For", "Bought", "Holds", "Expires"],
  timeline: ["Offered", "ETH added", "Accepted", "Canceled"],
  candidates(relation, state) {
    const owner = relation === "owner";
    switch (state) {
      case "open":
        if (owner) return { tag: tag("yours", "Your offer"), quiet: ["addEth", "cancelOffer"] };
        return relation === "holder"
          ? { tag: tag("waiting", "Offer for yours"), waiting: "accept" }
          : { tag: tag("open", "Offer") };
      case "not_started":
      case "stopped":
        return owner
          ? { tag: tag("yours", "Your offer"), quiet: ["addEth", "cancelOffer"] }
          : { tag: state === "stopped" ? tag("closed", "Offer stopped") : endedTag(state) };
      case "ended_with_asset":
        return owner ? { tag: tag("waiting", "Yours to withdraw"), waiting: "withdraw" } : { tag: tag("closed", "Ended") };
      default:
        return { tag: endedTag(state) };
    }
  },
};
