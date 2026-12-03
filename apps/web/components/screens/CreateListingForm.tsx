"use client";

import { useState } from "react";
import { parseEther } from "viem";
import { eth, pct, when, type Schedule } from "@market/protocol";
import { Toggle, Segmented, StepList, Button, PriceScheduleChart, TokenMedia, type Step } from "@/components/ui";
import { Loading } from "./states";
import { cx } from "@/lib/cx";
import { OrderFrame } from "@/components/order";
import styles from "./CreateListingForm.module.css";

export type Duration = "1D" | "3D" | "7D" | "30D";
export type Expires = "Never" | "30D" | "90D";
const DURATION_SECONDS: Record<Duration, bigint> = { "1D": 86400n, "3D": 259200n, "7D": 604800n, "30D": 2592000n };

export type CreateListingValue = {
  startPrice: string;
  changeOverTime: boolean;
  endPrice: string;
  duration: Duration;
  expires: Expires;
  maxRoyaltyBps: number;
};

export type SplitFigures = { salePrice: bigint; royalty: bigint; royaltyBps: number; fee: bigint; receive: bigint };

export type WalletNft = {
  nft: string;
  tokenId: string;
  collectionName: string | null;
  /** The NFT's own name from its metadata, e.g. "Opepen 1234"; falls back to collection and id. */
  name?: string | null;
  mediaSrc?: string | null;
  listed?: boolean;
};

export type RoyaltyOption = { label: string; bps: number };

export type CreateListingFormProps = {
  now: bigint;
  walletNfts: WalletNft[];
  /** Wallet holdings are still being read; shows a loading state instead of an empty wallet. */
  walletLoading?: boolean;
  /** The selected NFT as `nftKey(nft, tokenId)`: token ids repeat across collections. */
  selectedKey?: string;
  onSelect?: (key: string) => void;
  value: CreateListingValue;
  onChange?: (v: CreateListingValue) => void;
  /** Computed by the parent from feeBps/royaltyOf at each price (PLAN.md §5.3). */
  breakdown: { atStart: SplitFigures; atEnd?: SplitFigures };
  royaltyOptions: RoyaltyOption[];
  collectionRoyaltyBps?: number | null;
  /** Live StepList states from the tx flow; falls back to the default two todo steps. */
  steps?: Step[];
  cta?: React.ReactNode;
  /** Bulk listing: these token ids are selected and the panel describes one listing per NFT. */
  bulkIds?: string[];
  /** Cards that can't be added to the current bulk selection. */
  isUnavailable?: (n: WalletNft) => boolean;
  walletAction?: React.ReactNode;
  /** Under the wallet grid, e.g. entering an NFT the wallet list misses. */
  walletFooter?: React.ReactNode;
};

const parse = (s: string): bigint => {
  try {
    return parseEther(s || "0");
  } catch {
    return 0n;
  }
};

export const nftKey = (nft: string, tokenId: string) => `${nft.toLowerCase()}:${tokenId}`;
/** The NFT's full name, as its metadata gives it. */
export const nftName = (n: Pick<WalletNft, "name" | "collectionName" | "tokenId">) => n.name || `${n.collectionName ?? "NFT"} #${n.tokenId}`;

export function CreateListingForm(props: CreateListingFormProps) {
  const { now, walletNfts, selectedKey, onSelect, value, onChange, breakdown, royaltyOptions } = props;
  const first = walletNfts.find((n) => !n.listed);
  const [internalSel, setInternalSel] = useState(selectedKey ?? (first && nftKey(first.nft, first.tokenId)));
  const selected = selectedKey ?? internalSel;
  const sel = walletNfts.find((n) => nftKey(n.nft, n.tokenId) === selected);

  const set = <K extends keyof CreateListingValue>(k: K, v: CreateListingValue[K]) =>
    onChange?.({ ...value, [k]: v });

  const schedule: Schedule = {
    startPrice: parse(value.startPrice),
    endPrice: value.changeOverTime ? parse(value.endPrice) : parse(value.startPrice),
    startTime: now,
    endTime: value.changeOverTime ? now + DURATION_SECONDS[value.duration] : now,
  };

  const bulk = props.bulkIds;
  const tok = sel ? nftName(sel) : "#—";
  const steps: Step[] = props.steps ?? [
    { label: "Allow listing from this collection", state: "todo" },
    { label: `Create the listing for ${tok}`, state: "todo" },
  ];
  const listedNote = props.walletLoading ? "Loading NFTs…" : `${walletNfts.length} NFTs · ${walletNfts.filter((n) => n.listed).length} listed`;

  return (
    <div className={styles.layout}>
      <div className={styles.left}>
        <div className={styles.walletHead}>
          <span className={styles.strong}>Your wallet</span>
          <span className={styles.muted}>{listedNote}</span>
          {props.walletAction}
        </div>
        {props.walletLoading && walletNfts.length === 0 && <Loading label="Loading your NFTs" />}
        <div className={styles.nftGrid}>
          {walletNfts.map((n) => (
            <button
              key={nftKey(n.nft, n.tokenId)}
              type="button"
              className={styles.nftCard}
              disabled={n.listed || props.isUnavailable?.(n)}
              onClick={() => {
                setInternalSel(nftKey(n.nft, n.tokenId));
                onSelect?.(nftKey(n.nft, n.tokenId));
              }}
            >
              <span
                className={styles.nftMedia}
                data-selected={bulk ? !!sel && n.nft.toLowerCase() === sel.nft.toLowerCase() && bulk.includes(n.tokenId) : nftKey(n.nft, n.tokenId) === selected}
              >
                <TokenMedia src={n.mediaSrc} alt={nftName(n)} />
              </span>
              <span className={styles.nftMeta}>
                <span>
                  <b>{n.collectionName}</b>
                  <span className={styles.nftId}> #{n.tokenId}</span>
                </span>
                <span className={styles.muted}>{n.listed ? "Listed" : ""}</span>
              </span>
            </button>
          ))}
        </div>
        {props.walletFooter}
      </div>

      <OrderFrame noun="Listing" draft>
      <div className={styles.panel}>
        <div className={styles.collection}>{sel?.collectionName ?? "Collection"}</div>
        <div className={styles.title}>{bulk ? `${bulk.length} NFT${bulk.length === 1 ? "" : "s"}` : tok}</div>

        <div className={styles.cells}>
          <div className={styles.cellBaseline}>
            <span className={styles.cellLabel}>Start price</span>
            <PriceInput value={value.startPrice} onChange={(v) => set("startPrice", v)} />
          </div>
          <div className={styles.cellCenter}>
            <span className={styles.cellLabelInk}>Change price over time</span>
            <Toggle checked={value.changeOverTime} onChange={(v) => set("changeOverTime", v)} aria-label="Change price over time" />
          </div>
          {value.changeOverTime && (
            <>
              <div className={styles.cellBaseline}>
                <span className={styles.cellLabel}>End price</span>
                <PriceInput value={value.endPrice} onChange={(v) => set("endPrice", v)} />
              </div>
              <div className={styles.cellCenter}>
                <span className={styles.cellLabel}>Duration</span>
                <Segmented
                  options={(["1D", "3D", "7D", "30D"] as Duration[]).map((d) => ({ value: d, label: d }))}
                  value={value.duration}
                  onChange={(v) => set("duration", v)}
                  aria-label="Duration"
                />
              </div>
            </>
          )}
          <div className={styles.cellCenter}>
            <span className={styles.cellLabel}>Expires</span>
            <Segmented
              options={(["Never", "30D", "90D"] as Expires[]).map((e) => ({ value: e, label: e }))}
              value={value.expires}
              onChange={(v) => set("expires", v)}
              aria-label="Expires"
            />
          </div>
          <div className={styles.cellBaseline}>
            <span className={styles.cellLabel}>Royalty limit</span>
            <RoyaltyMenu options={royaltyOptions} value={value.maxRoyaltyBps} onChange={(v) => set("maxRoyaltyBps", v)} />
          </div>
        </div>

        {value.changeOverTime && (
          <div className={styles.chart}>
            <PriceScheduleChart
              schedule={schedule}
              now={now}
              variant="preview"
              width={424}
              height={36}
              leftLabel={`${eth(schedule.startPrice)} · now`}
              rightLabel={`${eth(schedule.endPrice)} · ${when(schedule.endTime, now)}`}
            />
          </div>
        )}

        <div className={styles.receiveBlock}>
          <div className={styles.receiveHead}>
            <span className={styles.muted}>You receive at least{bulk ? " per NFT" : ""}</span>
            <span className={styles.receiveFig}>
              {eth((breakdown.atEnd ?? breakdown.atStart).receive)} <span className={styles.unit}>ETH</span>
            </span>
          </div>
          <Breakdown atStart={breakdown.atStart} atEnd={breakdown.atEnd} />
        </div>

        {bulk && <div className={styles.copy}>One listing per NFT.</div>}

        <StepList steps={steps} className={styles.steps} />
        <div className={styles.cta}>{props.cta ?? <Button size="desktop" block>List {tok}</Button>}</div>
      </div>
      </OrderFrame>
    </div>
  );
}

function PriceInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <span className={styles.priceInput}>
      <input
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Price in ETH"
        placeholder="0.00"
        className={styles.priceField}
      />
      <span className={styles.unit}>ETH</span>
    </span>
  );
}

function RoyaltyMenu({
  options,
  value,
  onChange,
}: {
  options: RoyaltyOption[];
  value: number;
  onChange: (bps: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.bps === value);
  return (
    <span className={styles.royaltyMenu}>
      <button type="button" className={styles.royaltyButton} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {value >= 10000 ? "No limit" : pct(value)}{" "}
        <span className={styles.muted}>· {current?.label ?? "custom"} ▾</span>
      </button>
      {open && (
        <span className={styles.royaltyList}>
          {options.map((o) => (
            <button
              key={o.label}
              type="button"
              className={cx(styles.royaltyOpt, o.bps === value && styles.royaltyOptActive)}
              onClick={() => {
                onChange(o.bps);
                setOpen(false);
              }}
            >
              {o.label}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

function Breakdown({ atStart, atEnd }: { atStart: SplitFigures; atEnd?: SplitFigures }) {
  if (!atEnd) {
    return (
      <div className={styles.single}>
        <div className={styles.srow}>
          <span>Royalty {pct(atStart.royaltyBps)}</span>
          <span>−{eth(atStart.royalty, "up")}</span>
        </div>
        <div className={styles.srow}>
          <span>Market fee</span>
          <span>−{eth(atStart.fee, "up")}</span>
        </div>
      </div>
    );
  }
  return (
    <div className={styles.table}>
      <span />
      <span className={styles.colHead}>At start</span>
      <span className={styles.colHead}>At end</span>
      <span>Sale price</span>
      <span className={styles.num}>{eth(atStart.salePrice)}</span>
      <span className={styles.num}>{eth(atEnd.salePrice)}</span>
      <span>Royalty {pct(atStart.royaltyBps)}</span>
      <span className={styles.num}>−{eth(atStart.royalty, "up")}</span>
      <span className={styles.num}>−{eth(atEnd.royalty, "up")}</span>
      <span>Market fee</span>
      <span className={styles.num}>−{eth(atStart.fee, "up")}</span>
      <span className={styles.num}>−{eth(atEnd.fee, "up")}</span>
      <span className={styles.ink}>You receive</span>
      <span className={cx(styles.num, styles.ink)}>{eth(atStart.receive)}</span>
      <span className={cx(styles.num, styles.ink)}>{eth(atEnd.receive)}</span>
    </div>
  );
}
