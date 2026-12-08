"use client";

import { useState } from "react";
import { cx } from "@/lib/cx";
import { useApi } from "@/data/hooks";
import styles from "./TokenMedia.module.css";

// Square media, #111 placeholder. Renders an image URL via a plain <img> only — never inline
// SVG/HTML from token metadata (PLAN.md §8: an <img> SVG cannot run script). The lead passes URLs
// already routed through the server media proxy, or names the token (`nft` and `tokenId`) or
// collection (`nft` alone) and the image is looked up through /api/nfts.
export function TokenMedia({
  src,
  nft,
  tokenId,
  alt,
  size,
  className,
}: {
  src?: string | null;
  nft?: string;
  tokenId?: string | null;
  alt?: string;
  /** Fixed px square; omit to fill a square parent via aspect-ratio. */
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const lookup = src === undefined && nft ? (tokenId ? `/api/nfts/token?nft=${nft}&id=${tokenId}` : `/api/nfts/collection?nft=${nft}`) : null;
  const looked = useApi<{ image: string | null }>(lookup).data?.image;
  const image = src ?? looked;
  const show = image && !failed;
  return (
    <span
      className={cx(styles.media, size ? undefined : styles.fill, className)}
      style={size ? { width: size, height: size } : undefined}
    >
      {show && (
        <img
          className={styles.img}
          src={image}
          alt={alt ?? ""}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}
