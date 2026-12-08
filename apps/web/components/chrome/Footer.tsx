import Link from "next/link";
import { DEPLOYMENT } from "@/lib/deployment";
import { DOCS_ONLY, LEGACY_MARKET_URL } from "@/lib/env";
import styles from "./Chrome.module.css";

export function Footer() {
  return (
    <footer className={styles.footer}>
      <nav aria-label="Footer">
        {DOCS_ONLY ? null : <Link href="/faq">FAQ</Link>}
        <Link href="/docs">Docs</Link>
        {DEPLOYMENT.releaseId === "rights-v1" && DEPLOYMENT.chainId !== 31337 ? (
          <a href={LEGACY_MARKET_URL}>Legacy positions</a>
        ) : null}
      </nav>
    </footer>
  );
}
