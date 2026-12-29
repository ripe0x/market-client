"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAccount, usePublicClient } from "wagmi";
import styles from "./SellView.module.css";
import { getAddress, isAddress, type Address } from "viem";
import {
  collectionKind,
  eth,
  redeemShortfall,
  royaltyBpsCeil,
  sameAddress,
  type ApiCollection,
  type ApiPositions,
  type CollectionKind,
} from "@market/protocol";
import { CreateListingForm, nftKey, nftName, ConnectWallet, ErrorNote, Loading, type CreateListingValue, type WalletNft, type SplitFigures } from "@/components/screens";
import { useHead, useIndexer, useApi } from "@/data/hooks";
import { paths } from "@/data/indexer";
import { LagBanner, useRedeemValue, useRoyaltyBps } from "@/components/app/Trading";
import { FlowButton, useFlowUi } from "@/components/tx/Flow";
import { listingSteps, previewSplits, isApprovedToList } from "@/data/flows";
import { buildSaleSpec, parseEth } from "@/lib/listingConfig";
import { CHAIN_ID, holdingCollections } from "@/lib/env";
import { DEPLOYMENT } from "@/lib/deployment";

type Owned = { nft: Address; tokenId: string; name: string | null; collectionName: string | null; image: string | null };

const DEFAULT: CreateListingValue = { startPrice: "", changeOverTime: false, endPrice: "", duration: "7D", expires: "Never", maxRoyaltyBps: 0 };
const KEY = (wallet: string, nft: string, id: string) => `market:listing:${DEPLOYMENT.deploymentId}:${wallet.toLowerCase()}:${nft.toLowerCase()}:${id}`;

const KIND_COPY: Partial<Record<CollectionKind, string>> = {
  erc1155: "Market trades ERC721 NFTs. This collection is ERC1155.",
  punks: "CryptoPunks aren't ERC721. Use a wrapped Punk.",
  unknown: "This doesn't look like an ERC721 collection, so it can't be listed here.",
};

export function SellView({ nft, id }: { nft?: string; id?: string }) {
  const router = useRouter();
  const { address } = useAccount();
  const pub = usePublicClient();
  const head = useHead();

  const collectionsQuery = useIndexer<ApiCollection[]>(paths.collections({}));
  const collections = collectionsQuery.data ?? [];
  const colQuery = holdingCollections(collections).slice(0, 50).map((a) => `collection=${a}`).join("&");
  const holdingsQuery = useApi<Owned[]>(address && colQuery ? `/api/nfts/owned?owner=${address}&${colQuery}` : null);
  const holdings = holdingsQuery.data ?? [];
  const positions = useIndexer<ApiPositions>(address ? paths.positions(address) : null).data;

  const [manual, setManual] = useState<{ nft: Address; tokenId: string } | null>(null);
  const [manualNft, setManualNft] = useState("");
  const [manualId, setManualId] = useState("");

  // Grid: holdings (listable) + the user's open listings shown as "Listed" (disabled).
  const openListings = (positions?.listings ?? []).filter((l) => !l.withdrawable && l.status !== "sold" && l.status !== "cancelled");
  const walletNfts: WalletNft[] = useMemo(() => {
    const held: WalletNft[] = holdings.map((h) => ({ nft: h.nft, tokenId: h.tokenId, name: h.name, collectionName: h.collectionName, mediaSrc: h.image, listed: false }));
    const listed: WalletNft[] = openListings
      .filter((l) => l.nft && l.tokenId && !held.some((h) => sameAddress(h.nft, l.nft!) && h.tokenId === l.tokenId))
      .map((l) => ({ nft: l.nft!, tokenId: l.tokenId!, collectionName: l.collectionName ?? null, listed: true }));
    const all = [...held, ...listed];
    if (manual && !all.some((n) => sameAddress(n.nft, manual.nft) && n.tokenId === manual.tokenId))
      all.unshift({ nft: manual.nft, tokenId: manual.tokenId, collectionName: null, listed: false });
    return all;
  }, [holdings, positions, manual]); // eslint-disable-line react-hooks/exhaustive-deps

  const [selectedKey, setSelectedKey] = useState<string | undefined>(nft && id ? nftKey(nft, id) : undefined);
  // Bulk listing: token ids from the selected token's collection, each its own order.
  const [bulkIds, setBulkIds] = useState<string[] | null>(null);
  const selected = walletNfts.find((n) => nftKey(n.nft, n.tokenId) === selectedKey) ?? walletNfts.find((n) => !n.listed);
  const selNft = selected?.nft as Address | undefined;
  const selId = selected?.tokenId;
  const tok = selected ? nftName(selected) : "#—";
  const nameOf = (tid: bigint) => {
    const n = walletNfts.find((w) => selNft && sameAddress(w.nft, selNft) && w.tokenId === tid.toString());
    return n ? nftName(n) : `#${tid}`;
  };

  const [value, setValue] = useState<CreateListingValue>(DEFAULT);
  const [anchor, setAnchor] = useState<bigint>();

  // On token change: restore any saved draft (resume) or start fresh, anchoring the schedule to now.
  useEffect(() => {
    if (!address || !selNft || !selId) return;
    let restored: { value?: CreateListingValue; anchor?: string } = {};
    try {
      const raw = localStorage.getItem(KEY(address!, selNft, selId));
      if (raw) restored = JSON.parse(raw);
    } catch {}
    setValue(restored.value ?? DEFAULT);
    setAnchor(restored.anchor ? BigInt(restored.anchor) : head);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, selNft, selId]);

  // Persist the draft so a reload resumes step 2.
  useEffect(() => {
    if (!address || !selNft || !selId || !anchor) return;
    try {
      localStorage.setItem(KEY(address!, selNft, selId), JSON.stringify({ value, anchor: anchor?.toString() }));
    } catch {}
  }, [address, selNft, selId, value, anchor]);

  // The collection's royalty, for the breakdown label.
  const askedBps = useRoyaltyBps(selNft, selId);
  // What the token redeems for by burning (draft ERC-8060), when its collection reports one.
  const redeemValue = useRedeemValue(selNft, selId);
  const onChange = setValue;

  // Compatibility check for a manually entered (or any selected) collection.
  const [kind, setKind] = useState<CollectionKind | null>(null);
  useEffect(() => {
    if (!pub || !selNft) return setKind(null);
    let live = true;
    collectionKind(pub, selNft).then((k) => live && setKind(k));
    return () => {
      live = false;
    };
  }, [pub, selNft]);

  // Breakdown via previewSplits (fee from newOrderFeeBps, never hardcoded). The same reads set the
  // royalty limit (DECISIONS D3): the collection's royalty at the listed prices, rounded up, so a
  // sale is refused only if the collection raises its royalty after listing. `limitFor` names the
  // prices the limit was computed for; listing waits until it matches the form.
  const priceKey = `${selNft}:${selId}:${value.startPrice}:${value.changeOverTime ? value.endPrice : ""}`;
  const [limitFor, setLimitFor] = useState<string>();
  const [breakdown, setBreakdown] = useState<{ atStart: SplitFigures; atEnd?: SplitFigures }>({ atStart: { salePrice: 0n, royalty: 0n, royaltyBps: 0, fee: 0n, receive: 0n } });
  useEffect(() => {
    if (!pub || !selNft || !selId) return;
    const start = parseEth(value.startPrice);
    const end = value.changeOverTime ? parseEth(value.endPrice) : start;
    if (start === 0n) return;
    let live = true;
    (async () => {
      const prices = value.changeOverTime ? [start, end] : [start];
      const rows = await previewSplits(pub, selNft, BigInt(selId), prices).catch(() => null);
      if (!live || !rows) return;
      const limit = Math.max(...rows.map((r, i) => Number(royaltyBpsCeil(r.royaltyAsked, prices[i]!))));
      setValue((v) => (v.maxRoyaltyBps === limit ? v : { ...v, maxRoyaltyBps: limit }));
      setLimitFor(priceKey);
      const fig = (r: (typeof rows)[number]): SplitFigures => ({ salePrice: r.price, royalty: r.royalty, royaltyBps: askedBps ?? 0, fee: r.fee, receive: r.proceeds });
      setBreakdown(value.changeOverTime && rows[1] ? { atStart: fig(rows[0]!), atEnd: fig(rows[1]) } : { atStart: fig(rows[0]!) });
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pub, selNft, selId, value.startPrice, value.endPrice, value.changeOverTime, askedBps]);


  // Flow: approve the collection once (skipped when already approved), then list in one call.
  const [approved, setApproved] = useState(false);
  useEffect(() => {
    if (!pub || !selNft || !address) return;
    let live = true;
    isApprovedToList(pub, selNft, address, "sale").then((a) => live && setApproved(!!a));
    return () => {
      live = false;
    };
  }, [pub, selNft, address]);
  const ids = bulkIds ?? (selId ? [selId] : []);
  const items =
    anchor && selNft && address
      ? ids.map((tid) => ({ spec: buildSaleSpec(DEPLOYMENT, value, { nft: selNft, tokenId: BigInt(tid) }, anchor), tokenId: BigInt(tid) }))
      : [];
  const flowSteps = items.length ? listingSteps(selNft!, "sale", items, approved, nameOf) : [];
  const { flow, uiSteps } = useFlowUi(flowSteps, { kind: "sale", token: bulkIds ? `${bulkIds.length} NFTs` : tok });
  // The NFT being listed, frozen while the flow runs: once it leaves the wallet the selection falls
  // back to another NFT, and completion must still open the one that was listed.
  const listing = useRef({ nft: selNft, id: selId });
  if (!flow.running && !flow.done) listing.current = { nft: selNft, id: selId };
  const toggleBulk = (tid: string) =>
    setBulkIds((ids) => (ids!.includes(tid) ? (ids!.length > 1 ? ids!.filter((x) => x !== tid) : ids) : [...ids!, tid]));

  // A changing price starts at `anchor` and the expiry counts from it, so keep it at the current
  // block until the listing is created: a page left open must not create a listing that is already
  // part-way down its price curve. Frozen while a flow runs; creation is one call, nothing half made.
  useEffect(() => {
    if (anchor === undefined || flow.running) return;
    if (head - anchor > 30n) setAnchor(head);
  }, [head, anchor, flow.running]);

  if (!address) return <ConnectWallet to="list an NFT" />;
  if (!positions && !holdings.length && collections.length === 0) return <Loading />;

  const startOk = parseEth(value.startPrice) > 0n;
  const endOk = !value.changeOverTime || parseEth(value.endPrice) > 0n;
  const kindError = kind && kind !== "erc721" ? KIND_COPY[kind] : null;
  // Say what the token redeems for, and when the sale would pay less. Compared at the lowest
  // price the listing can reach. Not shown when listing several at once: each has its own value.
  const lowest = breakdown.atEnd ?? breakdown.atStart;
  const short = startOk && endOk && lowest.salePrice > 0n ? redeemShortfall(lowest.receive, redeemValue) : 0n;
  const canList = !!selected && !selected.listed && startOk && endOk && !kindError && !!flowSteps.length && askedBps !== undefined && limitFor === priceKey;

  return (
    <>
      <LagBanner />
      <CreateListingForm
        now={head}
        walletNfts={walletNfts}
        walletLoading={holdingsQuery.isLoading || collectionsQuery.isLoading}
        selectedKey={selected ? nftKey(selected.nft, selected.tokenId) : undefined}
        onSelect={(key) => (bulkIds ? toggleBulk(key.split(":")[1]!) : setSelectedKey(key))}
        bulkIds={bulkIds ?? undefined}
        isUnavailable={bulkIds ? (n) => !selNft || !sameAddress(n.nft, selNft) : undefined}
        walletAction={
          <button
            type="button"
            disabled={flow.running || !selId}
            onClick={() => setBulkIds((ids) => (ids ? null : selId ? [selId] : null))}
            className={styles.textButton}
          >
            {bulkIds ? "List one" : "List several"}
          </button>
        }
        value={value}
        onChange={onChange}
        breakdown={breakdown}
        steps={uiSteps}
        walletFooter={
          <ManualEntry
            nft={manualNft}
            id={manualId}
            onNft={setManualNft}
            onId={setManualId}
            onUse={() => {
              if (isAddress(manualNft) && /^\d+$/.test(manualId)) {
                setManual({ nft: getAddress(manualNft), tokenId: manualId });
                setSelectedKey(nftKey(manualNft, manualId));
              }
            }}
          />
        }
        cta={
          <>
            {kindError && <ErrorNote emphasis>{kindError}</ErrorNote>}
            {!bulkIds && redeemValue != null && redeemValue > 0n && (
              <ErrorNote emphasis={short > 0n}>
                {short > 0n
                  ? `You would receive ${eth(lowest.receive)} ETH. Burning ${tok} pays ${eth(redeemValue)} ETH now.`
                  : `${tok} redeems for ${eth(redeemValue)} ETH now if you burn it.`}{" "}
                While it is listed the listing holds it, so you can&apos;t redeem it until you claim it, and its value
                can change in the meantime.
              </ErrorNote>
            )}
            {holdingsQuery.isError && (
              <ErrorNote>{"Couldn't load the NFTs in your wallet. Reload to try again, or enter a contract address and NFT ID below."}</ErrorNote>
            )}
            <FlowButton
              flow={flow}
              label={bulkIds ? `List ${bulkIds.length} NFT${bulkIds.length === 1 ? "" : "s"}` : `List ${tok}`}
              disabled={!canList}
              stepsShowProgress
              onDone={() => {
                if (bulkIds) {
                  setBulkIds(null);
                  return router.push("/yours");
                }
                const { nft: n, id: t } = listing.current;
                try {
                  if (n && t) localStorage.removeItem(KEY(address!, n, t));
                } catch {}
                if (n && t) router.push(`/c/${n}/${t}`);
              }}
            />
          </>
        }
      />
    </>
  );
}

function ManualEntry({ nft, id, onNft, onId, onUse }: { nft: string; id: string; onNft: (v: string) => void; onId: (v: string) => void; onUse: () => void }) {
  return (
    <details className={styles.manual}>
      <summary>Don't see your NFT? Enter its contract and ID</summary>
      <div className={styles.manualRow}>
        <input className={styles.manualContract} placeholder="Contract address" value={nft} onChange={(e) => onNft(e.target.value)} />
        <input className={styles.manualId} placeholder="NFT ID" value={id} onChange={(e) => onId(e.target.value)} />
        <button type="button" className={styles.manualUse} onClick={onUse}>
          Use
        </button>
      </div>
    </details>
  );
}
