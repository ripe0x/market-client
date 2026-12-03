"use client";

import Link from "next/link";
import { useApi } from "@/data/hooks";
import { DEPLOYMENT } from "@/lib/deployment";

/** An order's Actions token artwork, read from its onchain metadata (Actions token id = the order
 * address). Links to the order page unless `link` is false. */
export function ActionsTokenArt({ order, className, link = true }: { order: string; className?: string; link?: boolean }) {
  const meta = useApi<{ name: string | null; image: string | null }>(
    DEPLOYMENT.actions ? `/api/nfts/token?nft=${DEPLOYMENT.actions}&id=${BigInt(order)}` : null,
  ).data;
  if (!meta?.image) return null;
  const img = <img className={className} src={meta.image} alt={meta.name ?? "Actions token"} />;
  return link ? (
    <Link href={`/o/${order}`} title="View the Actions token">
      {img}
    </Link>
  ) : (
    img
  );
}
