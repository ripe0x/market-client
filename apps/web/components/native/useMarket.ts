"use client";

import { useState, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAccount, usePublicClient, useWalletClient } from "wagmi";
import { useAddRecentTransaction } from "@rainbow-me/rainbowkit";
import {
  decodeFunctionData,
  encodeFunctionData,
  erc721Abi,
  isAddressEqual,
  parseAbi,
  type Address,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
} from "viem";
import { native, gasWithHeadroom } from "@market/protocol";
import { useDeployment } from "./MarketLink";
import { ConfirmationUnknown, refusedBeforeSending, SubmissionUnknown } from "@/lib/rpcError";
import { rehearsal } from "@/lib/mainnet";
import { CHAIN_ID } from "@/lib/env";

export function deployment() {
  const d = native.nativeDeployment(
    process.env.NEXT_PUBLIC_NATIVE_MARKET_CHAIN_ID,
    process.env.NEXT_PUBLIC_NATIVE_MARKET_ADDRESS,
    process.env.NEXT_PUBLIC_NATIVE_MARKET_RUNTIME_HASH,
    {
      nftPolicy: native.optionalNativeIdentity(
        process.env.NEXT_PUBLIC_NATIVE_NFT_POLICY_ADDRESS,
        process.env.NEXT_PUBLIC_NATIVE_NFT_POLICY_RUNTIME_HASH,
      ),
      nftListings: native.optionalNativeIdentity(
        process.env.NEXT_PUBLIC_NATIVE_NFT_LISTINGS_ADDRESS,
        process.env.NEXT_PUBLIC_NATIVE_NFT_LISTINGS_RUNTIME_HASH,
      ),
    },
  );
  if (d.chainId !== CHAIN_ID) throw new Error("Market and wallet networks differ.");
  return d;
}

type Listing = { collection: Address; tokenId: bigint; plan: native.NativePlan };
type RawCall = { to: Address; data: Hex; value: bigint };
const raw = ({ to, data, value }: RawCall) => ({ to, data, value });
const policyAbi = parseAbi(["function policy() view returns(address)"]);

export function useMarket() {
  const pub = usePublicClient() as PublicClient;
  const { address: account, chainId } = useAccount();
  const { data: wallet } = useWalletClient();
  const recent = useAddRecentTransaction();
  const cache = useQueryClient();
  const [pending, setPending] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const lock = useRef(false);
  const d = useDeployment() ?? deployment();

  async function transact<T>(
    label: string,
    work: (context: {
      address: Address;
      send: (call: RawCall, estimate?: bigint) => Promise<TransactionReceipt>;
      batch: (calls: RawCall[]) => Promise<TransactionReceipt[] | null>;
    }) => Promise<T>,
  ) {
    if (rehearsal) throw new Error("This Ethereum fork is read only.");
    if (!wallet || !account || !pub) throw new Error("Connect your wallet first.");
    if (lock.current) throw new Error("Wait for the previous transaction.");
    const address = account;
    const client = wallet;
    const check = async () => {
      if (
        chainId !== d.chainId ||
        client.chain?.id !== d.chainId ||
        (await client.getChainId()) !== d.chainId ||
        !isAddressEqual(client.account.address, address) ||
        (await client.getAddresses())[0]?.toLowerCase() !== address.toLowerCase()
      )
        throw new Error("Account or network changed. Review again.");
    };
    // A wallet can broadcast and still fail to answer. Only a clear refusal is safe to retry.
    const submitted = (error: unknown): never => {
      throw refusedBeforeSending(error) ? error : new SubmissionUnknown();
    };
    async function confirmed(hash: Hex) {
      recent({ hash, description: label });
      const receipt = await pub.waitForTransactionReceipt({ hash }).catch(() => {
        throw new ConfirmationUnknown(hash);
      });
      if (receipt.status !== "success" || receipt.transactionHash !== hash)
        throw new Error("Transaction failed or was replaced. Refresh before retrying.");
      return receipt;
    }
    async function send(call: RawCall, estimate?: bigint) {
      const gas = gasWithHeadroom(estimate ?? (await pub.estimateGas({ ...raw(call), account: address })));
      await check();
      const hash = await client.sendTransaction({ ...raw(call), gas, account: address, chain: client.chain }).catch(submitted);
      return confirmed(hash);
    }
    async function batch(calls: RawCall[]) {
      if (calls.length < 2 || process.env.NEXT_PUBLIC_WALLET_BATCHING === "off") return null;
      const caps = (await client.getCapabilities({ account: address }).catch(() => null)) as Record<
        number,
        { atomic?: { status?: string } }
      > | null;
      const capability = caps?.[d.chainId]?.atomic?.status as string | undefined;
      if (capability !== "supported" && capability !== "ready") return null;
      const sim = await pub.simulateCalls({ account: address, calls }).catch(() => null);
      if (!sim || sim.results.length !== calls.length || sim.results.some((r) => r.status !== "success"))
        throw new Error("Batch simulation failed. Review the listings or choose separate transactions.");
      await check();
      const { id } = await client.sendCalls({ account: address, chain: client.chain, calls, forceAtomic: true }).catch(submitted);
      const status = await client.waitForCallsStatus({ id, timeout: 180_000 }).catch(() => {
        throw new ConfirmationUnknown(id);
      });
      if (status.status !== "success" || !status.receipts?.length)
        throw new Error("Batch did not confirm. Check your wallet before retrying.");
      return Promise.all(status.receipts.map((r) => confirmed(r.transactionHash)));
    }
    lock.current = true;
    setPending(true);
    try {
      await check();
      return await work({ address, send, batch });
    } finally {
      lock.current = false;
      setPending(false);
      setRefresh((n) => n + 1);
      void cache.invalidateQueries({ queryKey: ["market-v1"] });
    }
  }

  function run(build: () => Promise<native.NativePlan>, label: string) {
    return transact(label, async ({ address, send }) => {
      const { call } = await build();
      if (!isAddressEqual(call.account, address) || call.destination === "nftListings")
        throw new Error("Review the account and transaction type.");
      const sim = await native.simulateNative(pub, d, call);
      return send(call, sim.estimatedGas);
    });
  }

  function list(
    build: (only?: { collection: Address; tokenId: bigint }) => Promise<Listing[]>,
    label: string,
    separate = false,
  ) {
    return transact(label, async ({ address, send, batch }) => {
      const blockNumber = await native.nativeBlock(pub, d);
      const helper = await native.verifiedListings(pub, d, blockNumber);
      const policy = await pub.readContract({
        address: helper,
        abi: policyAbi,
        functionName: "policy",
        blockNumber,
      });
      if (!d.nftPolicy || !isAddressEqual(policy, d.nftPolicy.address))
        throw new Error("Listing helper uses a different NFT policy.");
      const items = await build();
      if (!items.length) throw new Error("There are no remaining listings.");
      const calls: RawCall[] = [];
      const approvals = new Map<Listing, RawCall>();
      for (const item of items) {
        const {
          collection,
          tokenId,
          plan: { call },
        } = item;
        const { args } = decodeFunctionData({ abi: native.nativeListingsAbi, data: call.data });
        if (
          call.destination !== "nftListings" ||
          call.chainId !== d.chainId ||
          !isAddressEqual(call.account, address) ||
          !isAddressEqual(call.to, helper) ||
          call.value !== 0n ||
          !args?.[0] ||
          !isAddressEqual(args[0], collection) ||
          args[1] !== tokenId
        )
          throw new Error("Listing does not match the reviewed NFT.");
        await native.discoverNativeNFT(pub, d, collection, tokenId);
        const read = { address: collection, abi: erc721Abi, args: [tokenId], blockNumber } as const;
        const owner = await pub.readContract({ ...read, functionName: "ownerOf" });
        if (!isAddressEqual(owner, address)) throw new Error("NFT ownership changed.");
        if (!isAddressEqual(await pub.readContract({ ...read, functionName: "getApproved" }), helper)) {
          const approval = {
            to: collection,
            value: 0n,
            data: encodeFunctionData({ abi: erc721Abi, functionName: "approve", args: [helper, tokenId] }),
          };
          approvals.set(item, approval);
          calls.push(approval);
        }
        calls.push(raw(call));
      }
      const receipts = separate ? null : await batch(calls);
      const staged: TransactionReceipt[] = [];
      for (const item of items) {
        const { collection, tokenId } = item;
        if (!receipts) {
          const approval = approvals.get(item);
          if (approval) {
            await pub.call({ ...approval, account: address });
            staged.push(await send(approval));
          }
          // Re-read after each wallet prompt. Never silently adjust the reviewed floor.
          const next = (await build({ collection, tokenId })).find(
            (i) => i.tokenId === tokenId && isAddressEqual(i.collection, collection),
          );
          if (!next || next.plan.call.data !== item.plan.call.data)
            throw new Error("Listing terms changed. Review again. A completed approval may still be active.");
          const sim = await native.simulateNative(pub, d, item.plan.call);
          staged.push(await send(item.plan.call, sim.estimatedGas));
        }
        const { id } = await native.discoverNativeNFT(pub, d, collection, tokenId);
        if (!id || !(await native.nativeOrder(pub, d, id, "ask", address)).order.quantity)
          throw new Error("Transaction confirmed. Check current custody and listing in Yours before retrying.");
      }
      return receipts ?? staged;
    });
  }
  return { pub, d, account, run, list, transact, pending, refresh };
}
