// Pure: kept apart from nft.ts so it can be tested without a chain client.
import { getAddress, isAddress, type Address } from "viem";

export const ETHERSCAN_ROWS = 1000;
export type Row = { blockNumber?: unknown; contractAddress?: unknown; to?: unknown; tokenID?: unknown };

/** Candidates from ERC721 transfer rows, newest first, and the block to continue before.
 * A token counts when its newest row sends it to `owner`; current ownership is read onchain later.
 * A page ends on a block boundary, so the next page never repeats or skips a row. */
export function received(rows: Row[], owner: Address, full: boolean, limit = 48) {
  const found = new Map<Address, Set<bigint>>();
  const seen = new Set<string>();
  // A full window may end partway through its oldest block: leave that block to the next page.
  const oldest = full ? rows[rows.length - 1]?.blockNumber : undefined;
  let count = 0, current: string | undefined, next: bigint | undefined;
  for (const row of rows) {
    if (typeof row.blockNumber !== "string" || !/^\d{1,10}$/.test(row.blockNumber)) throw new Error("Invalid transfer row");
    if (row.blockNumber !== current) {
      if (current !== undefined && (count >= limit || row.blockNumber === oldest)) { next = BigInt(current); break; }
      current = row.blockNumber;
    }
    if (typeof row.to !== "string" || typeof row.contractAddress !== "string" || !isAddress(row.contractAddress) ||
        typeof row.tokenID !== "string" || !/^\d{1,78}$/.test(row.tokenID) || BigInt(row.tokenID) >= 2n ** 256n) continue;
    const nft = getAddress(row.contractAddress);
    const id = BigInt(row.tokenID);
    const key = nft + ":" + id;
    if (seen.has(key)) continue;
    seen.add(key);
    if (row.to.toLowerCase() !== owner.toLowerCase()) continue;
    found.set(nft, (found.get(nft) ?? new Set<bigint>()).add(id));
    count++;
  }
  // ponytail: a full window inside one block drops the rest of that block; page inside the block
  // if a wallet ever receives more than ETHERSCAN_ROWS NFTs in one block.
  if (next === undefined && oldest !== undefined) next = BigInt(oldest as string);
  return { found, next };
}
