"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAccount, usePublicClient } from "wagmi";
import type { Address } from "viem";
import { eth, redeemShortfall, sameAddress, type ApiOrder } from "@market/protocol";
import { AcceptOffer, ConnectWallet, Empty, ErrorNote, Loading, type EligibleNft, type AcceptBreakdown } from "@/components/screens";
import { useHead, useIndexer, useApi } from "@/data/hooks";
import { paths } from "@/data/indexer";
import { LagBanner, useRedeemValue } from "@/components/app/Trading";
import { FlowButton, useFlowUi } from "@/components/tx/Flow";
import { verb } from "@/lib/words";
import { acceptSteps, acceptQuote, isApprovedForBids } from "@/data/flows";

type Owned = { nft: Address; tokenId: string; image: string | null }[];
const ZERO: AcceptBreakdown = { offer: 0n, royalty: 0n, royaltyBps: 0, fee: 0n, receive: 0n };

export function AcceptView({ nft, order: orderAddr }: { nft: Address; order: Address }) {
  const router = useRouter();
  const now = useHead();
  const { address } = useAccount();
  const pub = usePublicClient();
  const order = useIndexer<ApiOrder>(paths.order(orderAddr)).data;
  const holdings = useApi<Owned>(address ? `/api/nfts/owned?owner=${address}&collection=${nft}` : null).data ?? [];

  const eligible: EligibleNft[] = (order?.anyToken ? holdings : holdings.filter((h) => h.tokenId === order?.tokenId))
    .filter((h) => sameAddress(h.nft, nft))
    .map((h) => ({ tokenId: h.tokenId, mediaSrc: h.image }));

  const [selected, setSelected] = useState<string | undefined>();
  useEffect(() => {
    if (!selected && eligible[0]) setSelected(eligible[0].tokenId);
  }, [eligible, selected]);

  const [breakdown, setBreakdown] = useState<AcceptBreakdown>(ZERO);
  const [approved, setApproved] = useState(false);
  useEffect(() => {
    if (!pub || !order || !selected || !address) return;
    let live = true;
    const id = BigInt(selected);
    acceptQuote(pub, order, id)
      .then((q) => {
        if (!live) return;
        const royaltyBps = q.price > 0n ? Number((q.royalty * 10_000n) / q.price) : 0;
        setBreakdown({ offer: q.price, royalty: q.royalty, royaltyBps, fee: q.fee, receive: q.proceeds });
      })
      .catch(() => live && setBreakdown(ZERO));
    isApprovedForBids(pub, nft, address, id).then((a) => live && setApproved(a));
    return () => {
      live = false;
    };
  }, [pub, order, selected, address, nft]);

  const tok = selected ? `#${selected}` : "the NFT";
  // A token that redeems for more than this offer pays (draft ERC-8060): say so before the sale.
  const redeemValue = useRedeemValue(nft, selected);
  const short = breakdown.offer > 0n ? redeemShortfall(breakdown.receive, redeemValue) : 0n;
  const flowSteps = order && selected ? acceptSteps(order, BigInt(selected), tok) : [];
  const { flow, uiSteps } = useFlowUi(flowSteps, { kind: "bid", token: tok });

  if (!order) return <Loading />;
  if (!address) return <ConnectWallet to="sell to this offer" />;

  return (
    <>
      <LagBanner />
      {eligible.length === 0 ? (
        <Empty title="No matching NFT" note="You hold no NFT this offer accepts. An NFT in a listing must be claimed first." />
      ) : (
        <AcceptOffer
          offer={order}
          now={now}
          eligible={eligible}
          breakdown={breakdown}
          selectedTokenId={selected}
          onSelect={setSelected}
          approved={approved}
          stepsOverride={uiSteps}
          cta={
            <>
              {short > 0n && redeemValue != null && (
                <ErrorNote emphasis>
                  This offer pays you {eth(breakdown.receive)} ETH. Burning {tok} pays {eth(redeemValue)} ETH now.
                </ErrorNote>
              )}
              <FlowButton flow={flow} label={approved ? verb.accept(breakdown.offer) : `Allow ${tok}`} onDone={() => router.push("/yours")} />
            </>
          }
        />
      )}
    </>
  );
}
