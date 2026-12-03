"use client";

import Link from "next/link";
import { useWaitingCount } from "@/components/views/YoursView";
import styles from "./Chrome.module.css";

/** "Yours" with the waiting count, in the signal, visible from every page. */
export function YoursLink({ className }: { className?: string }) {
  const n = useWaitingCount();
  return (
    <Link href="/yours" className={className}>
      Yours{n > 0 && <span className={styles.count} aria-label={`${n} waiting for you`}>{n}</span>}
    </Link>
  );
}
