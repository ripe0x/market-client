"use client";

import { useState } from "react";
import { useAccount, usePublicClient, useReadContract } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { erc721Abi, getAbiItem, zeroAddress, type Address } from "viem";
import { eth, when, until, sameAddress, priceAt, marketAbi, fixedSchedule, type ApiFill, type ApiOrder } from "@market/protocol";
import { TokenDetail, ErrorNote, Loading, type TokenOffer, type HistoryEvent, type ActionsTokenCard } from "@/components/screens";
import { Button, Input } from "@/components/ui";
import { useHead, useIndexer, useApi } from "@/data/hooks";
import { paths, type TokenView } from "@/data/indexer";
import { DEPLOYMENT } from "@/lib/deployment";
import { LagBanner, useRoyaltyBps } from "@/components/app/Trading";
import { FlowButton, useFlowUi } from "@/components/tx/Flow";
import { buySteps, claimSteps, setAskSteps, cancelAskSteps } from "@/data/flows";
import { parseEth } from "@/lib/listingConfig";
import { buyMaxPrice, controllerOf, deadlineOf, remaining, scheduleOf } from "@/lib/orderDisplay";

const statusNote = (o: ApiOrder, now: bigint): string | null => {
  const s = scheduleOf(o);
  switch (o.status) {
    case "not_started":
      return `This listing opens ${when(s.startTime, now)}.`;
    case "expired":
      return `This listing expired ${when(deadlineOf(o), now)}.`;
    case "blocked":
      return "Sale stopped: the collection's royalty is above the seller's limit.";
    default:
      return null;
  }
};

const transferEvent = getAbiItem({ abi: erc721Abi, name: "Transfer" });

/** The on-chain card of the Actions token for `order` (its id is the order address). The renderer
 * returns a data: URI, so it is decoded here; anything else shows nothing. Rendered as text and an
 * <img> only. */
function useActionsTokenCard(order: Address | undefined): ActionsTokenCard | null {
  const { data: uri } = useReadContract({
    address: DEPLOYMENT.actions,
    abi: erc721Abi,
    functionName: "tokenURI",
    args: order ? [BigInt(order)] : undefined,
    query: { enabled: !!order && !!DEPLOYMENT.actions, refetchInterval: 12_000 },
  });
  if (typeof uri !== "string" || !uri.startsWith("data:application/json")) return null;
  try {
    const comma = uri.indexOf(",");
    const body = uri.slice(comma + 1);
    const json = uri.slice(0, comma).endsWith(";base64") ? new TextDecoder().decode(Uint8Array.from(atob(body), (c) => c.charCodeAt(0))) : decodeURIComponent(body);
    const j = JSON.parse(json) as { name?: unknown; image?: unknown; attributes?: unknown };
    const image = typeof j.image === "string" && j.image.startsWith("data:image/") ? j.image : null;
    const attributes = Array.isArray(j.attributes)
      ? j.attributes.flatMap((a: { trait_type?: unknown; value?: unknown }) =>
          typeof a?.trait_type === "string" ? [{ trait_type: a.trait_type, value: String(a.value) }] : [],
        )
      : [];
    return { name: typeof j.name === "string" ? j.name : null, image, attributes };
  } catch {
    return null;
  }
}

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
        if (orders.has(to.toLowerCase())) return { ...base, kind: "Listed" };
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
  const holder = useReadContract({
    address: nft,
    abi: erc721Abi,
    functionName: "ownerOf",
    args: [BigInt(tokenId)],
    query: { refetchInterval: 12_000 },
  }).data;
  const history = useHistory(nft, tokenId, token?.fills);
  const moreFrom = useIndexer<{ items: ApiOrder[] }>(paths.listings({ collection: nft, limit: 7 })).data?.items ?? [];

  const listing = token?.listing ?? null;
  const own = !!(listing && address && sameAddress(controllerOf(listing), address));
  // A live listing order still holds the NFT whether or not it is for sale (D516).
  const holding = !!listing && listing.closedAt === null;
  const actionsCard = useActionsTokenCard(holding && listing ? listing.address : undefined);
  const ctx = { kind: "sale" as const, token: `#${tokenId}`, owner: own };
  const { flow } = useFlowUi(listing ? buySteps(listing) : [], ctx);
  const { flow: tokenFlow } = useFlowUi(listing ? buySteps(listing, 0n, false) : [], ctx);
  const { flow: claimFlow } = useFlowUi(listing ? claimSteps(listing) : [], ctx);
  const [askInput, setAskInput] = useState("");
  const askWei = parseEth(askInput);
  // The seller's royalty limit for the new price: the collection's current rate, so a later
  // increase stops the sale instead of taking more from the seller.
  const { flow: askFlow } = useFlowUi(
    listing && askWei > 0n && royaltyBps !== undefined ? setAskSteps(listing, fixedSchedule(askWei), 0n, royaltyBps ?? 0) : [],
    ctx,
  );
  const { flow: stopFlow } = useFlowUi(listing ? cancelAskSteps(listing) : [], ctx);

  // Independent eligibility: a sale whose collection royalty exceeds the seller's committed limit
  // reverts on every buy (RoyaltyAboveLimit). Determine this from the on-chain royalty (royaltyBps)
  // against the asking price's own limit, so a buy is withheld even if the indexer still reports
  // "live" (owner spec: check eligibility from chain data, not the possibly-lagging indexer).
  const limitBps = listing?.ask?.maxRoyaltyBps ?? listing?.maxRoyaltyBps ?? 0;
  const royaltyBlocked = !!listing && listing.kind === "sale" && royaltyBps != null && royaltyBps > limitBps;

  if (!token) return <Loading />;

  const offerHref = `/c/${nft}/${tokenId}/offer`;
  const offerBtn = (
    <Button href={offerHref} variant="secondary" size="desktop" block>
      Make offer
    </Button>
  );

  const mine = !!holder && sameAddress(holder, address);
  const buyable = listing && listing.status === "live" && !own && !royaltyBlocked;
  const nested = !!listing?.isActionsCollection;
  const note = royaltyBlocked
    ? "Sale stopped: the collection's royalty is above the seller's limit."
    : listing ? statusNote(listing, now) : null;

  let cta: React.ReactNode;
  let payNote = false;
  if (buyable && listing) {
    cta = (
      <>
        <FlowButton flow={flow} label={`Buy for ${eth(buyMaxPrice(scheduleOf(listing), now), "up")} ETH`} />
        {!nested && (
          <FlowButton flow={tokenFlow} label="Buy the listing's Actions token only" />
        )}
        {offerBtn}
      </>
    );
    payNote = true;
  } else if (own && holding && listing) {
    const forSale = listing.status === "live";
    cta = (
      <>
        <ErrorNote emphasis>
          {forSale
            ? `You own this listing's Actions token, for sale at ${eth(priceAt(scheduleOf(listing), now))} ETH.`
            : `You own this listing's Actions token. #${tokenId} is held in the order until you claim it.`}
        </ErrorNote>
        <FlowButton flow={claimFlow} label={`Claim #${tokenId}`} />
        <Input
          inputMode="decimal"
          placeholder={forSale ? "New price in ETH" : "Price in ETH"}
          value={askInput}
          onChange={(e) => setAskInput(e.target.value)}
          aria-label="Asking price in ETH"
        />
        <FlowButton
          flow={askFlow}
          label={askWei > 0n ? `Sell the listing's Actions token for ${eth(askWei)} ETH` : "Enter a price to sell"}
          disabled={askWei === 0n || royaltyBps === undefined}
        />
        {forSale && <FlowButton flow={stopFlow} label="Stop selling" />}
      </>
    );
  } else if (mine) {
    cta = (
      <>
        <ErrorNote emphasis>You own this.</ErrorNote>
        <Button href={`/sell?nft=${nft}&id=${tokenId}`} size="desktop" block>
          List for sale
        </Button>
      </>
    );
  } else {
    cta = (
      <>
        {own && <ErrorNote emphasis>This is your listing.</ErrorNote>}
        {note && <ErrorNote>{note}</ErrorNote>}
        {offerBtn}
      </>
    );
  }

  const offers: TokenOffer[] = (token.offers ?? []).map((o) => {
    const rem = remaining(o);
    return {
      price: priceAt(scheduleOf(o), now),
      desc: o.anyToken ? `Any ${o.collectionName ?? "collection"}${rem > 1 ? ` · ${rem} left` : ""}` : `For #${o.tokenId} only`,
      expires: until(deadlineOf(o), now),
    };
  });

  return (
    <>
      <LagBanner />
      <TokenDetail
        nft={nft}
        tokenId={tokenId}
        collectionName={token.collectionName}
        now={now}
        order={listing}
        holder={holding && listing ? listing.owner : holder}
        history={history.data}
        historyError={history.isError}
        mediaSrc={meta?.image ?? undefined}
        royaltyBps={royaltyBps}
        offers={offers}
        moreFrom={moreFrom.filter((o) => o.tokenId !== tokenId).slice(0, 6)}
        totalListed={moreFrom.length}
        cta={cta}
        payNote={payNote}
        actionsToken={actionsCard}
      />
    </>
  );
}
