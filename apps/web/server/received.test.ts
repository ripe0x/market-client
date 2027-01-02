import { expect, test } from "vitest";
import { getAddress } from "viem";
import { received } from "./received";

const owner = getAddress("0x00000000000000000000000000000000000000aa");
const other = "0x00000000000000000000000000000000000000bb";
const nft = getAddress("0x00000000000000000000000000000000000000cc");
const row = (blockNumber: number, tokenID: number, to = owner) =>
  ({ blockNumber: String(blockNumber), contractAddress: nft.toLowerCase(), to: to.toLowerCase(), tokenID: String(tokenID) });
const ids = (r: ReturnType<typeof received>) => [...(r.found.get(nft) ?? [])].map(Number);

test("a token's newest transfer decides whether it is a candidate", () => {
  const r = received([row(9, 1, other), row(8, 2), row(7, 1), row(6, 2)], owner, false);
  expect(ids(r)).toEqual([2]);
  expect(r.next).toBeUndefined();
});

test("a page ends on a block boundary once the limit is reached", () => {
  const r = received([row(9, 1), row(9, 2), row(8, 3), row(7, 4)], owner, false, 1);
  expect(ids(r)).toEqual([1, 2]);
  expect(r.next).toBe(9n);
});

test("a full window leaves its oldest block to the next page", () => {
  const r = received([row(9, 1), row(8, 2), row(8, 3)], owner, true);
  expect(ids(r)).toEqual([1]);
  expect(r.next).toBe(9n);
  expect(received([row(8, 2), row(8, 3)], owner, true).next).toBe(8n);
});

test("malformed rows are skipped and a bad block number is refused", () => {
  expect(ids(received([{ ...row(9, 1), tokenID: "x" }, row(9, 2)], owner, false))).toEqual([2]);
  expect(() => received([{ ...row(9, 1), blockNumber: "0x9" }], owner, false)).toThrow();
});
