import { Logo } from "@/components/ui";
import { SearchField } from "./SearchField";
import { WalletButton } from "./WalletButton";
import { MobileNav } from "./MobileNav";
import { TopNav } from "./TopNav";
import { Footer } from "./Footer";
import { Empty } from "@/components/screens/states";
import { DEPLOYMENT } from "@/lib/deployment";
import { DOCS_ONLY } from "@/lib/env";
import styles from "./Chrome.module.css";

export type MobileNavProps = React.ComponentProps<typeof MobileNav>;

// App chrome. Desktop: the 64px top bar (STYLE_GUIDE §4). Mobile: either the root header
// (logo + account + full-width search) or a sub-screen MobileNav when `mobileNav` is given.
export function Chrome({
  mobileNav,
  anyChain,
  children,
}: {
  mobileNav?: MobileNavProps;
  /** Show the page even where Market has no deployment (the docs). */
  anyChain?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className={styles.frame}>
      {/* Desktop top bar */}
      <header className={styles.topbar}>
        <Logo />
        {DOCS_ONLY ? null : (
          <>
            <div className={styles.search}>
              <SearchField />
            </div>
            <div className={styles.right}>
              <TopNav />
              <WalletButton />
            </div>
          </>
        )}
      </header>

      {/* Mobile header / nav */}
      {DOCS_ONLY ? (
        <div className={styles.mobileOnly}>
          <div className={styles.mobileHead}>
            <Logo />
          </div>
        </div>
      ) : mobileNav ? (
        <div className={styles.mobileOnly}>
          <MobileNav {...mobileNav} />
        </div>
      ) : (
        <div className={styles.mobileOnly}>
          <div className={styles.mobileHead}>
            <Logo />
            <WalletButton />
          </div>
          <div className={styles.mobileSearch}>
            <SearchField mobile />
          </div>
        </div>
      )}

      {/* No start block means Market has no deployment (and so no indexer) on this chain yet:
          say so instead of loading forever. */}
      <main className={styles.main}>
        {DEPLOYMENT.startBlock === null && !anyChain ? (
          <Empty
            title={`Market isn't deployed on ${DEPLOYMENT.name} yet.`}
            note="Listings and offers appear here once it is."
          />
        ) : (
          children
        )}
      </main>
      <Footer />
    </div>
  );
}
