"use client";

import { useState } from "react";
import Link from "next/link";
import { isAddress } from "viem";
import { shortAddress, type ApiOrder, type ApiSearch } from "@market/protocol";
import { specFor } from "@/lib/orderModel";
import { useIndexer } from "@/data/hooks";
import { paths } from "@/data/indexer";
import { isActionsCollection } from "@/lib/deployment";
import { cx } from "@/lib/cx";
import styles from "./SearchField.module.css";

// 520×42 desktop / full-width 44px mobile, 1px #333 (README). Results dropdown: Collections and
// NFTs groups matching name, symbol, address and `name #id` (DECISIONS D19). The Actions ERC721's
// own entries are excluded; an order address opens the order at /o/[address].
export function SearchField({ mobile }: { mobile?: boolean }) {
  const [q, setQ] = useState("");
  const [focused, setFocused] = useState(false);
  const term = q.trim();
  const { data: raw } = useIndexer<ApiSearch>(term.length >= 2 ? paths.search(term) : null);
  const data = raw && {
    collections: raw.collections.filter((c) => !isActionsCollection(c.address)),
    tokens: raw.tokens.filter((t) => !isActionsCollection(t.nft)),
  };
  // An address may be an order: any order opens at /o/[address].
  const { data: order } = useIndexer<ApiOrder>(isAddress(term) ? paths.order(term) : null);
  const open = focused && term.length >= 2 && (!!data || !!order);
  const hasResults = !!order || (!!data && (data.collections.length > 0 || data.tokens.length > 0));

  return (
    <div className={cx(styles.field, mobile && styles.mobile)}>
      <input
        className={styles.input}
        type="search"
        placeholder="Search collections, NFTs and orders"
        aria-label="Search collections, NFTs and orders"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 150)}
      />
      {open && (
        <div className={styles.results}>
          {!hasResults && <div className={styles.empty}>No matches</div>}
          {order && (
            <div className={styles.group}>
              <div className={styles.groupLabel}>Orders</div>
              <Link href={`/o/${order.address}`} className={styles.row} onClick={() => setQ("")}>
                <span className={styles.name}>{specFor(order.kind).noun}</span>
                <span className={styles.meta}>{shortAddress(order.address)}</span>
              </Link>
            </div>
          )}
          {!!data?.collections.length && (
            <div className={styles.group}>
              <div className={styles.groupLabel}>Collections</div>
              {data.collections.map((c) => (
                <Link key={c.address} href={`/c/${c.address}`} className={styles.row} onClick={() => setQ("")}>
                  <span className={styles.name}>{c.name ?? "Collection"}</span>
                  {c.symbol && <span className={styles.meta}>{c.symbol}</span>}
                </Link>
              ))}
            </div>
          )}
          {!!data?.tokens.length && (
            <div className={styles.group}>
              <div className={styles.groupLabel}>NFTs</div>
              {data.tokens.map((t) => (
                <Link key={`${t.nft}-${t.tokenId}`} href={`/c/${t.nft}/${t.tokenId}`} className={styles.row} onClick={() => setQ("")}>
                  <span className={styles.name}>{t.collectionName ?? "NFT"}</span>
                  <span className={styles.meta}>#{t.tokenId}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
