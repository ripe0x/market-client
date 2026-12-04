"use client";

import Link from "next/link";
import { shortAddress } from "@market/protocol";
import { useEnsName } from "@/data/ens";
import styles from "./Address.module.css";

/** Account page of an address on this site. */
export const accountHref = (a: string) => `/a/${a}`;

// The ENS name when the address has one, else middle truncation (STYLE_GUIDE §5). `account` links
// to the address's page here; `explorer` links out with ↗.
export function Address({
  value,
  account,
  explorer,
  head = 4,
  tail = 4,
  className,
}: {
  value: string;
  /** Link to the address's account page on this site. */
  account?: boolean;
  /** Explorer base URL (EXPLORER, evm.now), or null for no link. Ignored with `account`. */
  explorer?: string | null;
  head?: number;
  tail?: number;
  className?: string;
}) {
  const name = useEnsName(value);
  const shown = name ?? shortAddress(value, head, tail);
  const cls = `${styles.addr} ${className ?? ""}`;
  if (account) {
    return (
      <Link className={cls} href={accountHref(value)} title={value}>
        {shown}
      </Link>
    );
  }
  if (!explorer) return <span className={cls} title={value}>{shown}</span>;
  return (
    <a className={cls} href={`${explorer}/address/${value}`} target="_blank" rel="noopener noreferrer" title={value}>
      {shown} <span className={styles.ext}>↗</span>
    </a>
  );
}
