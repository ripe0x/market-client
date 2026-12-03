import { eth } from "@market/protocol";

/*
 * One word per idea, one verb per outcome (design pass §3.6). scripts/check-styles.mjs fails on
 * the retired words in UI strings.
 *
 *   Idea              Say                                            Retired
 *   any order         order; or its kind: listing, offer,             position
 *                     reserved action
 *   its ERC721        the Actions token; the listing's Actions token  token, card
 *   holder of it      owner ("You" when it is you)                   seller, residual, controller, payee
 *   who made it       issuer; "Listed by", "Offered by"              maker, creator
 *   the artwork       the NFT; #212; Driftlines #212                 token, item
 *   end time          expires: "Expires Sat 14:00", "Never"          deadline, perpetual
 *
 * Contract steps nobody needs to think about (finalize expiry, release, release credit) fold into
 * the verb for the outcome: Claim for an NFT, Withdraw for ETH.
 */

/** Button labels name the outcome with the object and amount. `id` is "#212". */
export const verb = {
  buy: (id: string, wei: bigint) => `Buy ${id} for ${eth(wei, "up")} ETH`,
  buyActionsToken: (wei: bigint) => `Buy the Actions token for ${eth(wei, "up")} ETH`,
  claim: (id: string) => `Claim ${id}`,
  withdraw: (wei: bigint) => `Withdraw ${eth(wei)} ETH`,
  list: (id: string) => `List ${id}`,
  listActionsToken: (wei?: bigint) => (wei ? `List the Actions token for ${eth(wei)} ETH` : "List the Actions token"),
  changePrice: "Change price",
  unlist: "Unlist",
  accept: (wei: bigint) => `Accept ${eth(wei)} ETH`,
  cancelOffer: "Cancel offer",
} as const;
