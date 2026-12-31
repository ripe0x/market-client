"use client";

import Link, { useDeployment } from "./MarketLink";
import { marketPath } from "@/lib/marketRelease";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useConnectModal, useAddRecentTransaction } from "@rainbow-me/rainbowkit";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAccount, usePublicClient, useWalletClient } from "wagmi";
import { encodeFunctionData, getAddress, isAddress, isAddressEqual, parseEventLogs, zeroAddress, type Address, type PublicClient } from "viem";
import { sepolia } from "viem/chains";
import { gasWithHeadroom } from "@market/protocol";
import { marketPrintsAbi as abi, marketPrintsBytecode, marketPrintsRuntime } from "../../../../test-assets/MarketPrints";
import { ConfirmationUnknown, refusedBeforeSending, rpcMessage, SubmissionUnknown } from "@/lib/rpcError";
import { Button } from "@/components/ui";
import s from "./Market.module.css";

const saved = "market:11155111:prints";

async function verify(pub: PublicClient, address: Address) {
  if ((await pub.getCode({ address })) !== marketPrintsRuntime)
    throw new Error("This address is not a Market Prints collection on Sepolia.");
  const [artist, fee] = await pub.readContract({ address, abi, functionName: "royaltyInfo", args: [1n, 10000n] });
  if (fee !== 500n || artist === zeroAddress) throw new Error("Unexpected royalty terms.");
  return artist;
}

export default function Prints({ collection }: { collection: string }) {
  const router = useRouter();
  const d = useDeployment();
  const { address: account, chainId } = useAccount();
  const { data: wallet } = useWalletClient();
  const pub = usePublicClient() as PublicClient;
  const { openConnectModal } = useConnectModal();
  const recent = useAddRecentTransaction();
  const cache = useQueryClient();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [previous, setPrevious] = useState("");
  const [token, setToken] = useState<bigint>();
  const address = isAddress(collection) ? getAddress(collection) : undefined;
  const royalty = useQuery({
    queryKey: ["sepolia-prints", address],
    queryFn: () => verify(pub, address!),
    enabled: !!address,
    retry: 1,
  });

  useEffect(() => {
    try {
      const last = localStorage.getItem(saved);
      if (last && isAddress(last)) setPrevious(last);
    } catch { /* Storage is optional. The collection link also works across wallets. */ }
  }, []);

  async function sign() {
    if (lock.current || !wallet || !account || (collection && !address)) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setToken(undefined);
    try {
      if (chainId !== sepolia.id || (await pub.getChainId()) !== sepolia.id)
        throw new Error("Switch to Sepolia first.");
      if (address && (await verify(pub, address)) !== royalty.data)
        throw new Error("The collection changed. Review the royalty again.");
      const call = address
        ? { to: address, data: encodeFunctionData({ abi, functionName: "mint" }) }
        : { data: marketPrintsBytecode };
      const gas = gasWithHeadroom(await pub.estimateGas({ account, ...call, value: 0n }));
      if ((await wallet.getChainId()) !== sepolia.id ||
          (await wallet.getAddresses())[0]?.toLowerCase() !== account.toLowerCase())
        throw new Error("Wallet or network changed. Review again.");
      const hash = await wallet.sendTransaction({ account, chain: sepolia, ...call, gas, value: 0n })
        .catch((e: unknown) => { throw refusedBeforeSending(e) ? e : new SubmissionUnknown(); });
      recent({ hash, description: address ? "Mint Market Print" : "Deploy Market Prints" });
      const receipt = await pub.waitForTransactionReceipt({ hash })
        .catch(() => { throw new ConfirmationUnknown(hash); });
      if (receipt.status !== "success" || receipt.transactionHash !== hash || !isAddressEqual(receipt.from, account))
        throw new Error("Transaction failed or was replaced. Check your wallet before retrying.");
      if (!address) {
        const created = receipt.contractAddress;
        if (!created || !isAddressEqual(await verify(pub, created), account))
          throw new Error("Deployment confirmed. Check the collection in your wallet before retrying.");
        try { localStorage.setItem(saved, created); } catch { /* Keep the URL usable. */ }
        router.replace(marketPath(d, "/prints/" + created));
        return;
      }
      const transfer = parseEventLogs({ abi, eventName: "Transfer", logs: receipt.logs })
        .find(log => isAddressEqual(log.address, address) && log.args.from === zeroAddress && isAddressEqual(log.args.to, account));
      if (!transfer || !isAddressEqual(await pub.readContract({ address, abi, functionName: "ownerOf",
        args: [transfer.args.tokenId], blockNumber: receipt.blockNumber }), account))
        throw new Error("Mint confirmed. Check ownership before retrying.");
      try { localStorage.setItem(saved, address); } catch { /* Manual NFT entry remains available. */ }
      setToken(transfer.args.tokenId);
      void cache.invalidateQueries({ queryKey: ["sell-holdings"] });
    } catch (e) {
      setError(rpcMessage(e, "Couldn’t complete this transaction."));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <section className={s.info}>
      <h1 className={s.title}>Market Prints</h1>
      <p>Sepolia test NFTs · ERC721 · Onchain artwork</p>
      {collection ? (
        <>
          <p>Collection {collection}</p>
          {!address ? <p role="alert">Invalid collection address.</p> :
            royalty.error ? <p role="alert">{royalty.error.message}</p> :
            !royalty.data ? <p>Checking collection…</p> : (
              <>
                <p>Anyone with this page link can mint. Each mint sends one NFT to your wallet.</p>
                <p>5% resale royalty to {royalty.data}</p>
              </>
            )}
        </>
      ) : (
        <>
          <p>Deploy a test collection, then mint a print to list on Market. Share the collection link so other wallets can mint too.</p>
          <p>Your deploying wallet receives a 5% royalty on Market sales.</p>
          {previous && <p><Link href={"/prints/" + previous}>Open your last collection</Link></p>}
        </>
      )}
      <p>0 ETH plus Sepolia gas</p>
      <div className={s.actions}>
        {!account ? <Button onClick={openConnectModal}>Connect wallet</Button> :
          <Button busy={busy} disabled={busy || !wallet || chainId !== sepolia.id || (!!collection && !royalty.data)} onClick={sign}>
            {collection ? "Mint print" : "Deploy test collection"}
          </Button>}
        {address && token !== undefined && <Button href={marketPath(d, `/sell?nft=${address}&id=${token}`)}>List print #{String(token)}</Button>}
      </div>
      {error && <p role="alert">{error}</p>}
      {address && token !== undefined && <p role="status">Print #{String(token)} is in your wallet.</p>}
      {collection && <p><Link href="/prints">Start another collection</Link></p>}
    </section>
  );
}
