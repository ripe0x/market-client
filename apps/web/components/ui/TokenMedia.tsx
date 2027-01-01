"use client";

import { useState } from "react";
import { cx } from "@/lib/cx";
import { useApi } from "@/data/hooks";
import styles from "./TokenMedia.module.css";

// Keep untrusted artwork in an image element, including SVGs.
export function TokenMedia({
  src,
  nft,
  tokenId,
  alt,
  size,
  natural = false,
  className,
}: {
  src?: string | null;
  nft?: string;
  tokenId?: string | null;
  alt?: string;
  /** Fixed square thumbnails take precedence over natural sizing. */
  size?: number;
  natural?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState<string>();
  const lookup = src === undefined && nft ? (tokenId ? `/api/nfts/token?nft=${nft}&id=${tokenId}` : `/api/nfts/collection?nft=${nft}`) : null;
  const looked = useApi<{ image: string | null }>(lookup).data?.image;
  const image = src ?? looked;
  const show = image && image !== failed;
  return (
    <span
      className={cx(styles.media, size ? undefined : natural && show ? styles.natural : styles.fill, className)}
      style={size ? { width: size, height: size } : undefined}
    >
      {show && (
        <img
          className={styles.img}
          src={image}
          alt={alt ?? ""}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(image)}
        />
      )}
    </span>
  );
}
