"use client";

import { useAccount, usePublicClient, useReadContract } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { erc721Abi, getAbiItem, zeroAddress, type Address } from "viem";
import { eth, pct, when, sameAddress, priceAt, marketAbi, orderAbi, type ApiFill, type ApiOrder } from "@market/protocol";
import { TokenDetail, Loading, type TokenOffer, type HistoryEvent } from "@/components/screens";
import { Address as AddressText } from "@/components/ui";
import { ActionBar, ActionsTokenTab, Notice, StatusLine } from "@/components/order";
import { useBoundActions, useOrderModel } from "@/components/order/OrderActions";
import { useHead, useIndexer, useApi } from "@/data/hooks";
import { paths, type TokenView } from "@/data/indexer";
import { DEPLOYMENT } from "@/lib/deployment";
import { LagBanner, useRedeemValue, useRoyaltyBps } from "@/components/app/Trading";
import { deadlineOf, remaining, scheduleOf } from "@/lib/orderDisplay";
import { verb } from "@/lib/words";

const transferEvent = getAbiItem({ abi: erc721Abi, name: "Transfer" });

/**
 * The token's ownership history, newest first, from its own Transfer logs on chain (the indexer
 * only tracks Market contracts). Sales are labelled from the indexer's fills by transaction;
 * moves into and out of a Market order are listings and their returns, or claims after the
 * listing's Actions token was sold. A sale of only the listing's Actions token moves no NFT, so it
 * comes from the fills alone (D516).
 */
function useHistory(nft: Address, tokenId: string, fills: ApiFill[] | undefined) {
  const pub = usePublicClient();
  return useQuery({
    queryKey: ["history", DEPLOYMENT.deploymentId, nft, tokenId, fills?.length ?? -1],
    enabled: !!pub && !!fills,
    refetchInterval: 12_000,
    queryFn: async (): Promise<HistoryEvent[]> => {
      // ponytail: whole-range getLogs filtered by tokenId; page by block range if an RPC caps it.
      const logs = await pub!.getLogs({ address: nft, event: transferEvent, args: { tokenId: BigInt(tokenId) }, fromBlock: 0n, toBlock: "latest" });
      const parties = [...new Set(logs.flatMap((l) => [l.args.from!, l.args.to!]).filter((a) => a !== zeroAddress))];
      const orders = new Set(
        (await Promise.all(parties.map((a) => pub!.readContract({ address: DEPLOYMENT.market, abi: marketAbi, functionName: "isOrder", args: [a] }).catch(() => false))))
          .flatMap((yes, i) => (yes ? [parties[i]!.toLowerCase()] : [])),
      );
      const blocks = [...new Set(logs.map((l) => l.blockNumber))];
      const times = new Map(await Promise.all(blocks.map(async (b) => [b, Number((await pub!.getBlock({ blockNumber: b })).timestamp)] as const)));
      const nftFills = (fills ?? []).filter((f) => f.delivered === "nft");
      const tokenFills = (fills ?? []).filter((f) => f.delivered === "actions_token");
      const sale = new Map(nftFills.map((f) => [f.tx.toLowerCase(), f]));
      const resold = new Set(tokenFills.map((f) => f.order.toLowerCase()));
      const events = logs.map((l): HistoryEvent => {
        const from = l.args.from!, to = l.args.to!, f = sale.get(l.transactionHash.toLowerCase());
        const base = { from, to, time: times.get(l.blockNumber)!, tx: l.transactionHash };
        if (f) return { ...base, kind: "Sold", from: f.seller, to: f.buyer, price: BigInt(f.price) };
        if (from === zeroAddress) return { ...base, kind: "Minted" };
        if (orders.has(to.toLowerCase())) return { ...base, kind: "Listed", order: to };
        if (orders.has(from.toLowerCase())) return { ...base, kind: resold.has(from.toLowerCase()) ? "Claimed" : "Returned" };
        return { ...base, kind: "Transferred" };
      });
      for (const f of tokenFills) {
        events.push({ kind: "Actions token sold", from: f.seller, to: f.buyer, price: BigInt(f.price), time: f.timestamp, tx: f.tx });
      }
      // Newest first; within one block, later events first (logs, then token-only sales, are in order).
      return events.map((e, i) => ({ e, i })).sort((a, b) => b.e.time - a.e.time || b.i - a.i).map(({ e }) => e);
    },
  });
}

export function TokenDetailView({ nft, tokenId }: { nft: Address; tokenId: string }) {
  const now = useHead();
  const { address } = useAccount();
  const token = useIndexer<TokenView>(paths.token(nft, tokenId)).data;
  const meta = useApi<{ name: string | null; image: string | null }>(`/api/nfts/token?nft=${nft}&id=${tokenId}`).data;
  const royaltyBps = useRoyaltyBps(nft, tokenId);
  const redeemValue = useRedeemValue(nft, tokenId);
  const holder = useReadContract({
    address: nft,
    abi: erc721Abi,
    functionName: "ownerOf",
    args: [BigInt(tokenId)],
    query: { refetchInterval: 12_000 },
  }).data;
  // An Actions token carries its order's free ETH (D524).
  const isActions = !!DEPLOYMENT.actions && sameAddress(nft, DEPLOYMENT.actions);
  const holdsEth = useReadContract({
    address: `0x${BigInt(tokenId).toString(16).padStart(40, "0")}` as Address,
    abi: orderAbi,
    functionName: "freeBalance",
    query: { enabled: isActions, refetchInterval: 12_000 },
  }).data;
  const history = useHistory(nft, tokenId, token?.fills);
  const moreFrom = useIndexer<{ items: ApiOrder[] }>(paths.listings({ collection: nft, limit: 7 })).data?.items ?? [];

  const listing = token?.listing ?? null;
  // A live listing order still holds the NFT whether or not it is for sale (D516).
  const holding = !!listing && listing.closedAt === null;
  // Independent eligibility: a sale whose collection royalty exceeds the seller's committed limit
  // reverts on every buy (RoyaltyAboveLimit). Determined from the on-chain royalty against the
  // asking price's own limit, so the sale reads as stopped even if the indexer still says "live".
  const limitBps = listing?.ask?.maxRoyaltyBps ?? listing?.maxRoyaltyBps ?? 0;
  const royaltyBlocked = !!listing && listing.kind === "sale" && royaltyBps != null && royaltyBps > limitBps;

  if (!token) return <Loading />;

  const mine = !!holder && sameAddress(holder, address);
  const best = [...(token.offers ?? [])].sort((x, y) => (priceAt(scheduleOf(y), now) > priceAt(scheduleOf(x), now) ? 1 : -1))[0];
  let status: React.ReactNode;
  let cta: React.ReactNode;
  if (holding && listing) {
    const o: ApiOrder = royaltyBlocked && listing.status === "live" ? { ...listing, status: "blocked" } : listing;
    status = (
      <>
        <ActionsTokenTab noun="Listing" address={o.address} owner={o.owner} ownerLabel="Listed by" yours={!!address && sameAddress(o.owner, address)} flush />
        <ListingStatus o={o} viewer={address} now={now} />
        {royaltyBlocked && (
          <Notice label="Royalty above the owner's limit">
            {`${token.collectionName ?? "The collection"} now asks ${pct(royaltyBps ?? 0)}. The limit is ${pct(limitBps)}.`}
          </Notice>
        )}
        {o.status === "live" && redeemValue != null && redeemValue > priceAt(scheduleOf(o), now) && (
          <Notice label="Priced below its redeemable value">
            {`The collection says this NFT redeems for ${eth(redeemValue)} ETH now.`}
          </Notice>
        )}
      </>
    );
    cta = <ListingBar o={o} viewer={address} now={now} />;
  } else if (mine) {
    // Decision 2: an offer on an NFT you hold is waiting for you, so Accept leads.
    status = (
      <StatusLine
        tag={best ? { weight: "waiting", text: "Offer for yours" } : { weight: "yours", text: "In your wallet" }}
        fact={best ? `Best of ${token.offers.length} ${token.offers.length === 1 ? "offer" : "offers"}` : undefined}
      />
    );
    const list = { label: verb.list(`#${tokenId}`), href: `/sell?nft=${nft}&id=${tokenId}` };
    cta = best ? (
      <ActionBar primary={{ label: verb.accept(priceAt(scheduleOf(best), now)), href: `/c/${nft}/offers/${best.address}/sell` }} secondary={list} />
    ) : (
      <ActionBar primary={list} />
    );
  } else {
    status = <StatusLine tag={{ weight: "closed", text: "Not for sale" }} fact={holder ? <>In <AddressText value={holder} account />{"'s wallet"}</> : undefined} />;
    cta = <ActionBar secondary={{ label: "Make offer", href: `/c/${nft}/${tokenId}/offer` }} />;
  }

  const offers: TokenOffer[] = (token.offers ?? [])
    .map((o) => ({
      address: o.address,
      price: priceAt(scheduleOf(o), now),
      maker: o.owner,
      anyToken: !!o.anyToken,
      buys: remaining(o),
      deadline: deadlineOf(o),
    }))
    .sort((a, b) => (b.price > a.price ? 1 : b.price < a.price ? -1 : 0));

  return (
    <>
      <LagBanner />
      <TokenDetail
        nft={nft}
        tokenId={tokenId}
        collectionName={token.collectionName}
        tokenName={meta?.name}
        now={now}
        order={listing}
        holder={holding && listing ? listing.owner : holder}
        history={history.data}
        historyError={history.isError}
        mediaSrc={meta?.image ?? undefined}
        royaltyBps={royaltyBps}
        redeemValue={redeemValue}
        offers={offers}
        moreFrom={moreFrom.filter((o) => o.tokenId !== tokenId).slice(0, 6)}
        totalListed={moreFrom.length}
        status={status}
        cta={cta}
        payNote={false}
        holdsEth={isActions ? holdsEth : undefined}
      />
    </>
  );
}

function ListingStatus({ o, viewer, now }: { o: ApiOrder; viewer: Address | undefined; now: bigint }) {
  const { actions } = useOrderModel(o, viewer, now);
  const fact = o.status === "not_started" ? `Starts ${when(scheduleOf(o).startTime, now)}` : undefined;
  // A plain "For sale" says nothing the price and Buy button don't; the lister is in the tab.
  if (actions.tag.weight === "open" && !fact) return null;
  return <StatusLine tag={actions.tag} fact={fact} />;
}

function ListingBar({ o, viewer, now }: { o: ApiOrder; viewer: Address | undefined; now: bigint }) {
  const { actions } = useOrderModel(o, viewer, now);
  const { bar, sheet } = useBoundActions(o, actions, viewer, now);
  return (
    <>
      <ActionBar {...bar} />
      {sheet}
    </>
  );
}
