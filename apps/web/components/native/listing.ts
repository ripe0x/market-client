import { native } from "@market/protocol";
import {
  isAddressEqual,
  keccak256,
  maxUint256,
  parseAbi,
  parseEther,
  zeroAddress,
  type Address,
  type PublicClient,
} from "viem";

const abi = parseAbi([
  "function policy() view returns (address)",
  "function feePolicy() view returns (address)",
  "function currentFee() view returns (uint16,address)",
  "function supportsInterface(bytes4 interfaceId) view returns (bool)",
  "function royaltyInfo(uint256 tokenId, uint256 gross) view returns (address,uint256)",
  "function ownerOf(uint256 tokenId) view returns (address)",
]);

export type Selection = { collection: Address; tokenId: bigint };
export type ListingQuote = Selection & {
  price: bigint;
  feeBps: number;
  income: Address;
  fee: bigint;
  artist: Address;
  royalty: bigint;
  net: bigint;
};
export const keyOf = (item: Selection) => item.collection.toLowerCase() + ":" + item.tokenId;

export function amount(input: string): bigint | undefined {
  if (!/^(?:\d{1,78}(?:\.\d{0,18})?|\.\d{1,18})$/.test(input)) return;
  const wei = parseEther(input);
  if (wei <= maxUint256) return wei;
}

// Before deposit there is no Action to quote. Mirror NFTPolicy.payouts at one block,
// including the policy's caller identity and its cap on the collection's royalty.
export async function quoteListings(
  pub: PublicClient,
  d: native.NativeDeployment,
  account: Address,
  selection: Selection[],
  price: bigint,
) {
  const blockNumber = await native.nativeBlock(pub, d);
  const helper = await native.verifiedListings(pub, d, blockNumber);
  const configured = d.nftPolicy;
  if (!configured) throw new Error("NFT listings are unavailable on this deployment.");
  const policy = await pub.readContract({ address: helper, abi, functionName: "policy", blockNumber });
  const code = await pub.getCode({ address: policy, blockNumber });
  if (!isAddressEqual(policy, configured.address) || !code || keccak256(code) !== configured.runtimeHash)
    throw new Error("The listing helper and configured NFT policy do not match.");

  const feePolicy = await pub.readContract({ address: policy, abi, functionName: "feePolicy", blockNumber });
  const [feeBps, income] = await pub.readContract({
    address: feePolicy,
    abi,
    functionName: "currentFee",
    blockNumber,
  });
  if (feeBps > 100) throw new Error("The current listing fee is outside the permitted range.");
  const fee = (price * BigInt(feeBps)) / 10_000n;
  const payments = await native.paymentsAddress(pub, d, blockNumber);
  const rows: ListingQuote[] = [];
  const royaltySupport = new Map<Address, boolean>();
  for (const item of selection) {
    const { collection, tokenId } = item;
    const read = { address: collection, abi, blockNumber, account: policy } as const;
    if (!royaltySupport.has(collection)) {
      const [erc165, invalid, erc721, erc2981] = await Promise.all(
        (["0x01ffc9a7", "0xffffffff", "0x80ac58cd", "0x2a55205a"] as const).map((id) =>
          pub.readContract({ ...read, functionName: "supportsInterface", args: [id] }),
        ),
      );
      if (!erc165 || invalid || !erc721) throw new Error("Choose an ERC721 collection.");
      royaltySupport.set(collection, !!erc2981);
    }
    const owner = await pub.readContract({ ...read, functionName: "ownerOf", args: [tokenId] });
    if (!isAddressEqual(owner, account))
      throw new Error(`Your wallet no longer owns #${tokenId}. Check your account before trying again.`);
    const [artist, requested] = royaltySupport.get(collection)
      ? await pub.readContract({ ...read, functionName: "royaltyInfo", args: [tokenId, price] })
      : ([zeroAddress, 0n] as const);
    const royalty = requested > price - fee ? price - fee : requested;
    if (royalty > 0n && [zeroAddress, d.market, payments].some((a) => isAddressEqual(a, artist)))
      throw new Error(`Invalid royalty recipient for #${tokenId}.`);
    rows.push({ ...item, price, feeBps, fee, income, artist, royalty, net: price - fee - royalty });
  }
  return rows;
}

// A staged approval can complete before a listing. Never repeat a confirmed listing
// or infer success from the NFT disappearing from the seller's wallet.
export async function listedAction(
  pub: PublicClient,
  d: native.NativeDeployment,
  seller: Address,
  item: Selection,
) {
  const { id, blockNumber } = await native.discoverNativeNFT(pub, d, item.collection, item.tokenId);
  if (!id) return;
  const order = await pub.readContract({
    address: d.market,
    abi: native.nativeMarketAbi,
    functionName: "askOf",
    args: [id, seller],
    blockNumber,
  });
  if (order.quantity === 1n) return { id, key: keyOf(item) };
}

export function sameQuote(a: ListingQuote, b: ListingQuote) {
  return (
    keyOf(a) === keyOf(b) &&
    a.feeBps === b.feeBps &&
    a.income === b.income &&
    a.royalty === b.royalty &&
    a.artist === b.artist &&
    a.price === b.price &&
    a.net === b.net
  );
}

export const executionAbi = parseAbi([
  "event Executed(uint256 indexed id,address indexed holder,address indexed beneficiary,uint256 units,bytes32 resultHash,uint256 receiptId)",
]);
