import Link from "next/link";
import { cx } from "@/lib/cx";
import { Logo } from "@/components/ui";
import { SearchField } from "./SearchField";
import { WalletButton } from "./WalletButton";
import { MobileNav } from "./MobileNav";
import { YoursLink } from "./YoursLink";
import { Empty } from "@/components/screens/states";
import { DEPLOYMENT } from "@/lib/deployment";
import { LEGACY_MARKET_URL } from "@/lib/env";
import styles from "./Chrome.module.css";

export type MobileNavProps = React.ComponentProps<typeof MobileNav>;

// App chrome. Desktop: the 64px top bar (STYLE_GUIDE §4). Mobile: either the root header
// (logo + account + full-width search) or a sub-screen MobileNav when `mobileNav` is given.
export function Chrome({
  sellActive,
  mobileNav,
  anyChain,
  children,
}: {
  sellActive?: boolean;
  mobileNav?: MobileNavProps;
  /** Show the page even where Market has no deployment (the docs). */
  anyChain?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <>
      {/* Desktop top bar */}
      <header className={styles.topbar}>
        <Logo />
        <div className={styles.search}>
          <SearchField />
        </div>
        <div className={styles.right}>
          <Link href="/sell" className={cx(styles.sell, sellActive && styles.sellActive)}>
            Sell
          </Link>
          <YoursLink className={styles.sell} />
          <Link href="/faq" className={styles.sell}>FAQ</Link>
          <Link href="/docs" className={styles.sell}>Docs</Link>
          {DEPLOYMENT.releaseId === "rights-v1" && DEPLOYMENT.chainId !== 31337 ? <a href={LEGACY_MARKET_URL} className={styles.sell}>Legacy positions</a> : null}
          <WalletButton />
        </div>
      </header>

      {/* Mobile header / nav */}
      {mobileNav ? (
        <div className={styles.mobileOnly}>
          <MobileNav {...mobileNav} />
        </div>
      ) : (
        <div className={styles.mobileOnly}>
          <div className={styles.mobileHead}>
            <Logo />
            <YoursLink className={styles.mobileYours} />
            <WalletButton />
          </div>
          <div className={styles.mobileSearch}><Link href="/faq">FAQ</Link> · <Link href="/docs">Docs</Link>
            {DEPLOYMENT.releaseId === "rights-v1" && DEPLOYMENT.chainId !== 31337 ? <> · <a href={LEGACY_MARKET_URL}>Legacy positions</a></> : null}
            <SearchField mobile />
          </div>
        </div>
      )}

      {/* No start block means Market has no deployment (and so no indexer) on this chain yet:
          say so instead of loading forever. */}
      {DEPLOYMENT.startBlock === null && !anyChain ? (
        <Empty
          title={`Market isn't deployed on ${DEPLOYMENT.name} yet.`}
          note="Listings and offers appear here once it is."
        />
      ) : (
        children
      )}
    </>
  );
}
