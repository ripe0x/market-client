import { expect, test } from "vitest";
import { actionsFor, relationOf, specFor, stateOf, type Relation, type State } from "./orderModel";
import type { ActionKind } from "@market/protocol";

const A = "0x00000000000000000000000000000000000000a1" as const;
const B = "0x00000000000000000000000000000000000000b2" as const;

test("relation: owner wins, then holder of a matching NFT, then issuer", () => {
  expect(relationOf({ owner: A, issuer: A }, A.toUpperCase().replace("0X", "0x") as never)).toBe("owner");
  expect(relationOf({ owner: B, issuer: A }, A, true)).toBe("holder");
  expect(relationOf({ owner: B, issuer: A }, A)).toBe("issuer");
  expect(relationOf({ owner: B, issuer: B }, A)).toBe("other");
  expect(relationOf({ owner: B, issuer: B }, undefined)).toBe("other");
});

const base = { status: "live", deadline: "0", closedAt: null, withdrawable: false, escrowed: false, balance: "0" } as const;

test("state follows chain time, not the indexer's snapshot", () => {
  expect(stateOf(base, 100n)).toBe("open");
  expect(stateOf({ ...base, status: "not_for_sale", escrowed: true }, 100n)).toBe("held");
  expect(stateOf({ ...base, status: "blocked" }, 100n)).toBe("stopped");
  expect(stateOf({ ...base, status: "underfunded" }, 100n)).toBe("stopped");
  // Live at request time, expired since, NFT or ETH still inside.
  expect(stateOf({ ...base, deadline: "50", escrowed: true }, 100n)).toBe("ended_with_asset");
  expect(stateOf({ ...base, deadline: "50", balance: "1" }, 100n)).toBe("ended_with_asset");
  expect(stateOf({ ...base, deadline: "50" }, 100n)).toBe("ended");
  expect(stateOf({ ...base, status: "cancelled", closedAt: 1, withdrawable: true }, 100n)).toBe("ended_with_asset");
  expect(stateOf({ ...base, status: "sold", closedAt: 1 }, 100n)).toBe("sold");
  expect(stateOf({ ...base, status: "sold_out", closedAt: 1 }, 100n)).toBe("sold");
  expect(stateOf({ ...base, status: "executed", closedAt: 1 }, 100n)).toBe("used");
  expect(stateOf({ ...base, status: "claimed", closedAt: 1 }, 100n)).toBe("ended");
  expect(stateOf({ ...base, status: "invalid" }, 100n)).toBe("invalid");
});

// kind · relation · state · ownerExecutes → tag weight, tag, primary, secondary
const table: [ActionKind, Relation, State, boolean, string, string, string?, string?][] = [
  ["sale", "other", "open", false, "open", "For sale", "buy", "makeOffer"],
  ["sale", "owner", "open", false, "yours", "Yours · Listed", undefined, "changePrice"],
  ["sale", "owner", "held", false, "waiting", "Yours to claim", "claim", "listActionsToken"],
  ["sale", "other", "held", false, "closed", "Not for sale", undefined, "makeOffer"],
  ["sale", "issuer", "held", false, "yours", "Issued by you", undefined, "makeOffer"],
  ["sale", "other", "stopped", false, "closed", "Sale stopped", undefined, "makeOffer"],
  ["sale", "owner", "stopped", false, "waiting", "Yours to claim", "claim", "changePrice"],
  ["sale", "other", "not_started", false, "closed", "Starts", undefined, "makeOffer"],
  ["sale", "owner", "ended_with_asset", false, "waiting", "Yours to claim", "claim"],
  ["sale", "other", "ended_with_asset", false, "closed", "Ended"],
  ["sale", "owner", "sold", false, "closed", "Sold"],
  ["bid", "owner", "open", false, "yours", "Your offer", undefined, "addEth"],
  ["bid", "holder", "open", false, "waiting", "Offer for yours", "accept"],
  ["bid", "other", "open", false, "open", "Offer"],
  ["bid", "other", "stopped", false, "closed", "Offer stopped"],
  ["bid", "owner", "ended_with_asset", false, "waiting", "Yours to withdraw", "withdraw"],
  ["bid", "owner", "sold", false, "closed", "Sold"],
  ["reserved", "owner", "open", true, "waiting", "Yours to use", "use", "cancel"],
  ["reserved", "owner", "open", false, "yours", "Yours", "use", "cancel"],
  ["reserved", "other", "open", false, "open", "Available", "use"],
  ["reserved", "other", "open", true, "closed", "Not for sale"],
  ["reserved", "owner", "ended_with_asset", false, "waiting", "Yours to withdraw", "withdraw", "release"],
  ["reserved", "owner", "ended", false, "closed", "Ended", undefined, "release"],
  ["reserved", "other", "ended", false, "closed", "Ended"],
  ["reserved", "other", "used", false, "closed", "Used"],
  ["unknown", "owner", "open", false, "yours", "Yours", undefined, "cancel"],
  ["unknown", "other", "open", false, "closed", "Not for sale"],
  ["unknown", "owner", "ended_with_asset", false, "waiting", "Yours to withdraw", "withdraw"],
];

test.each(table)("%s · %s · %s (ownerExecutes %s)", (kind, rel, state, ownerExecutes, weight, text, primary, secondary) => {
  const a = actionsFor(specFor(kind), rel, state, { ownerExecutes });
  expect(a.tag).toEqual({ weight, text });
  expect(a.primary).toBe(primary);
  expect(a.secondary).toBe(secondary);
});

test("cancel never leads, and nothing appears twice", () => {
  const kinds: ActionKind[] = ["sale", "bid", "reserved", "unknown"];
  const rels: Relation[] = ["owner", "issuer", "holder", "other"];
  const states: State[] = ["open", "held", "not_started", "stopped", "ended_with_asset", "sold", "used", "ended", "invalid"];
  for (const k of kinds) for (const r of rels) for (const s of states) for (const oe of [true, false]) {
    const a = actionsFor(specFor(k), r, s, { ownerExecutes: oe });
    expect(["cancel", "cancelOffer", "unlist"]).not.toContain(a.primary);
    const all = [a.primary, a.secondary, ...a.more].filter(Boolean);
    expect(new Set(all).size).toBe(all.length);
    // Only the owner, or a holder accepting an offer, is ever waited on.
    if (a.tag.weight === "waiting") expect(r === "owner" || (k === "bid" && r === "holder")).toBe(true);
  }
});

test("an unrecognised kind falls back to the generic frame", () => {
  expect(specFor("whatever" as ActionKind).kind).toBe("unknown");
});
