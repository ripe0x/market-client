import { parseAbi, type Address, type PublicClient } from "viem";

/**
 * Draft ERC-8060 (`IERC721Value`): an ERC721 whose tokens carry native ETH that the owner
 * redeems by burning the token. Shapes and TBD implement it. `valueOf` is whatever the
 * collection's own contract reports. Market does not verify it and no order depends on it, so
 * the client shows it as the collection's claim and never as a guarantee.
 */
export const erc721ValueAbi = parseAbi([
  "function valueOf(uint256 tokenId) view returns (uint256)",
  "function burn(uint256 tokenId)",
  "function supportsInterface(bytes4 interfaceId) view returns (bool)",
]);

/** `valueOf(uint256) ^ burn(uint256)`. */
export const ERC721_VALUE_INTERFACE = "0x88495fe7" as const;

/**
 * Wei `tokenId` redeems for right now, as its collection reports it. Null when the collection
 * does not advertise the interface, the token does not exist, or the read fails.
 */
export async function redeemableValue(client: PublicClient, nft: Address, tokenId: bigint): Promise<bigint | null> {
  try {
    const supported = await client.readContract({
      address: nft,
      abi: erc721ValueAbi,
      functionName: "supportsInterface",
      args: [ERC721_VALUE_INTERFACE],
    });
    if (!supported) return null;
    return await client.readContract({ address: nft, abi: erc721ValueAbi, functionName: "valueOf", args: [tokenId] });
  } catch {
    return null;
  }
}

/**
 * What a seller gives up by taking `proceeds` when burning the token would pay `value` right
 * now. 0n when selling pays at least as much, or when the token has no redeemable value.
 */
export const redeemShortfall = (proceeds: bigint, value: bigint | null | undefined): bigint =>
  value != null && value > proceeds ? value - proceeds : 0n;
