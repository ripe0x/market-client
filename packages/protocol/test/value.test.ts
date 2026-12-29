// Draft ERC-8060 (`IERC721Value`): the read, the shortfall arithmetic, and on a real local chain
// what it means next to a sale: the value follows the token into a listing and on to the buyer.
import { parseEther, toFunctionSelector, type Address, type PublicClient } from "viem";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { erc721Abi, INTERFACE } from "../src/erc721";
import { newOrderFeeBps, royaltyOf } from "../src/orders";
import { fixedSchedule } from "../src/schedule";
import { split } from "../src/split";
import * as tx from "../src/tx";
import { ERC721_VALUE_INTERFACE, erc721ValueAbi, redeemableValue, redeemShortfall } from "../src/value";
import { ACCOUNTS, artifacts, deployValueCollection, mint, startChain, type Chain } from "../devchain";
import { createdOrder, send } from "../devchain/send";

const E = (s: string) => parseEther(s);

describe("interface", () => {
  test("the id is valueOf xor burn, and is the constant the client checks", () => {
    const xor = BigInt(toFunctionSelector("valueOf(uint256)")) ^ BigInt(toFunctionSelector("burn(uint256)"));
    expect(`0x${xor.toString(16).padStart(8, "0")}`).toBe(ERC721_VALUE_INTERFACE);
    expect(INTERFACE.erc721Value).toBe(ERC721_VALUE_INTERFACE);
  });
});

describe("redeemShortfall", () => {
  test("zero unless burning pays more than the sale", () => {
    expect(redeemShortfall(E("1"), null)).toBe(0n);
    expect(redeemShortfall(E("1"), undefined)).toBe(0n);
    expect(redeemShortfall(E("1"), 0n)).toBe(0n);
    expect(redeemShortfall(E("1"), E("1"))).toBe(0n);
    expect(redeemShortfall(E("1"), E("1") + 1n)).toBe(1n);
    expect(redeemShortfall(0n, E("0.3"))).toBe(E("0.3"));
  });
});

describe("on a local chain", () => {
  const [, SELLER, BUYER] = ACCOUNTS;
  let c: Chain;
  let backed: Address;
  let pub: PublicClient;
  beforeAll(async () => {
    c = await startChain();
    pub = c.pub as PublicClient;
    backed = await deployValueCollection(c);
  }, 120_000);
  afterAll(() => c?.stop());

  /** Mint a token of the value collection to `to` with `value` ETH behind it. */
  async function mintBacked(to: Address, value: bigint): Promise<bigint> {
    const call = { address: backed, abi: artifacts.ValueNFT.abi, functionName: "mint", args: [to], value } as const;
    const { result } = await c.pub.simulateContract({ ...call, account: ACCOUNTS[0] });
    await send(c, ACCOUNTS[0], call);
    return result;
  }

  test("a token of a value collection reports what is behind it", async () => {
    expect(await redeemableValue(pub, backed, await mintBacked(SELLER, E("0.3")))).toBe(E("0.3"));
    expect(await redeemableValue(pub, backed, await mintBacked(SELLER, 0n))).toBe(0n);
  });

  test("null for a collection without the interface, with and without ERC2981", async () => {
    const { plain, driftlines } = c.collections!;
    expect(await redeemableValue(pub, plain, await mint(c, plain, SELLER))).toBeNull();
    expect(await redeemableValue(pub, driftlines, await mint(c, driftlines, SELLER))).toBeNull();
  });

  test("null for a missing token, an ERC1155, a contract with no such function and a wallet", async () => {
    expect(await redeemableValue(pub, backed, 999_999n)).toBeNull();
    expect(await redeemableValue(pub, c.collections!.erc1155, 1n)).toBeNull();
    expect(await redeemableValue(pub, c.collections!.refusingReceiver, 1n)).toBeNull();
    expect(await redeemableValue(pub, BUYER, 1n)).toBeNull();
  });

  test("follows a value that falls", async () => {
    const id = await mintBacked(SELLER, E("0.3"));
    await send(c, SELLER, { address: backed, abi: artifacts.ValueNFT.abi, functionName: "setValue", args: [id, E("0.1")] });
    expect(await redeemableValue(pub, backed, id)).toBe(E("0.1"));
  });

  test("against the real split: the fee alone can put a sale under the value", async () => {
    const id = await mintBacked(SELLER, E("0.3"));
    const value = (await redeemableValue(pub, backed, id))!;
    const feeBps = await newOrderFeeBps(pub, c.deployment);
    const proceeds = async (price: bigint) => split(price, feeBps, (await royaltyOf(pub, c.deployment, backed, id, price))[1]).proceeds;
    // 1% fee, no royalty on this collection.
    expect(await proceeds(E("0.25"))).toBe(E("0.2475"));
    expect(redeemShortfall(await proceeds(E("0.25")), value)).toBe(E("0.0525"));
    // Listing at exactly the value still pays the seller less than burning would.
    expect(redeemShortfall(await proceeds(E("0.3")), value)).toBe(E("0.003"));
    expect(redeemShortfall(await proceeds(E("0.5")), value)).toBe(0n);
  });

  test("a listed token keeps its value, the seller cannot redeem it, and the buyer can", async () => {
    const d = c.deployment;
    const id = await mintBacked(SELLER, E("0.3"));
    await send(c, SELLER, tx.approveToken(backed, d.exchange!, id));
    const spec = tx.saleSpec(d, { nft: backed, tokenId: id, schedule: fixedSchedule(E("0.5")), maxRoyaltyBps: 0 });
    const order = createdOrder((await send(c, SELLER, tx.create(d, spec))).receipt);

    // The order holds the token now. Its value is unchanged and still readable.
    expect(await c.pub.readContract({ address: backed, abi: erc721Abi, functionName: "ownerOf", args: [id] })).toBe(order);
    expect(await redeemableValue(pub, backed, id)).toBe(E("0.3"));
    // The seller no longer holds it, so cannot burn it for its value.
    await expect(
      c.pub.simulateContract({ address: backed, abi: erc721ValueAbi, functionName: "burn", args: [id], account: SELLER }),
    ).rejects.toThrow();

    // Buy and claim in one execution: the token, and its value, go to the buyer.
    await send(c, BUYER, tx.buy(order, BUYER, E("0.5")));
    expect(await c.pub.readContract({ address: backed, abi: erc721Abi, functionName: "ownerOf", args: [id] })).toBe(BUYER);
    expect(await redeemableValue(pub, backed, id)).toBe(E("0.3"));

    const before = await c.pub.getBalance({ address: BUYER });
    const { gas } = await send(c, BUYER, { address: backed, abi: erc721ValueAbi, functionName: "burn", args: [id] });
    expect((await c.pub.getBalance({ address: BUYER })) - before).toBe(E("0.3") - gas);
    expect(await redeemableValue(pub, backed, id)).toBeNull();
  });
});
