"use client";

import { useAccount } from "wagmi";
import { actorKey, demo } from "@/lib/localDemo";
import Link, { useDeployment } from "./MarketLink";
import { ethereum, rehearsal } from "@/lib/mainnet";
import { fromManifest, isV110, marketPath, releaseManifest } from "@/lib/marketRelease";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { isAddress, zeroAddress, maxUint256 } from "viem";
import { Button, Logo } from "@/components/ui";
import { CHAIN_ID } from "@/lib/env";
import { short, hrefFor, receiptStart } from "./data";
import field from "@/components/chrome/SearchField.module.css";
import s from "./Market.module.css";

function HeaderIcon({ icon }: { icon: "search" | "close" }) {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
      {icon === "search" && <circle cx="8" cy="8" r="6" />}
      <path d={icon === "search" ? "M12.5 12.5 18 18" : "M3 3L17 17M17 3L3 17"} />
    </svg>
  );
}

function Search({ expanded, onNavigate }: { expanded: boolean; onNavigate: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (expanded) input.current?.focus();
  }, [expanded]);
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const d = useDeployment() ?? (ethereum && fromManifest(ethereum));
  const go = (href: string) => {
    setError("");
    onNavigate();
    router.push(marketPath(d, href));
  };
  const [error, setError] = useState("");
  // Keep the query in the box while its results are showing.
  const query = path.endsWith("/search") ? params.get("q") ?? "" : "";
  return (
    <form
      id="market-search"
      className={s.search}
      onSubmit={(e) => {
        e.preventDefault();
        const query = String(new FormData(e.currentTarget).get("query")).trim();
        if (!query || query.length > 128 || query.includes("\0"))
          return setError("Enter a name, number or address up to 128 characters.");
        if (/^\d+$/.test(query)) {
          const id = BigInt(query);
          if (id > maxUint256) return setError("This number is too large.");
          if (id >= receiptStart) return go(hrefFor(String(id)));
        }
        const parts = query.split(/[\s/#:]+/);
        const [address, id] = parts;
        if (/^0x/i.test(query)) {
          if (!address || !isAddress(address) || address === zeroAddress)
            return setError("Check the address.");
          if (parts.length === 2 && id && /^\d+$/.test(id) && BigInt(id) <= maxUint256)
            return go("/c/" + address + "/" + BigInt(id));
          if (parts.length !== 1) return setError("Enter an address or a collection address and NFT number.");
        }
        go("/search?q=" + encodeURIComponent(query));
      }}
    >
      <input
        ref={input}
        type="search"
        key={query}
        defaultValue={query}
        className={field.input}
        name="query"
        autoComplete="off"
        aria-invalid={!!error}
        aria-describedby={error ? "search-error" : undefined}
        aria-label="Find an Action, receipt, wallet or NFT"
        placeholder="Search"
        onChange={() => setError("")}
      />
      <button type="submit" aria-label="Find">
        <HeaderIcon icon="search" />
      </button>
      {error && <small id="search-error" role="alert">{error}</small>}
    </form>
  );
}

function WalletPicker() {
  const { address, isConnecting, isReconnecting } = useAccount();
  return (
    <select
      className={s.wallet}
      aria-label="Local test wallet"
      value={address ?? ""}
      onChange={e => {
        sessionStorage.setItem(actorKey, e.target.value);
        location.reload();
      }}
    >
      <option disabled value="">{isConnecting || isReconnecting ? "Connecting…" : "Check Anvil"}</option>
      {demo!.wallets.map(w => <option key={w.address} value={w.address}>{w.name} · {short(w.address)}</option>)}
    </select>
  );
}

// Each Market keeps its own balances and receipts. The earlier release stays at its own address.
const previousMarket = process.env.NEXT_PUBLIC_PREVIOUS_MARKET_URL;

export function NativeFrame({ children }: { children: ReactNode }) {
  const path = usePathname().replace(/^\/v1(?=\/|$)/, "").replace(/^\/1\.\d+(?:\.\d+)?(?=\/|$)/, "") || "/";
  const d = useDeployment() ?? (ethereum && fromManifest(ethereum));
  const version = d && releaseManifest(d)?.version;
  const dual = CHAIN_ID === 11155111 && process.env.NEXT_PUBLIC_PREVIOUS_INDEXER_URL && version && process.env.NEXT_PUBLIC_MARKET_DUAL === "1";
  const other = d && isV110(d) ? "1.0.0" : "1.1.0";
  const docsOnly = process.env.NEXT_PUBLIC_DOCS_ONLY === "1";
  const [searching, setSearching] = useState(false);
  const searchButton = useRef<HTMLButtonElement>(null);
  const close = () => setSearching(false);
  return (
    <div className={s.shell}>
      <header
        className={s.header}
        data-panel={searching ? "search" : undefined}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !searching) return;
          event.preventDefault();
          searchButton.current?.focus();
          close();
        }}
      >
        <div className={s.brand}>
          <Logo href={marketPath(d, "/")} />
          {(CHAIN_ID === 11155111 || rehearsal) && (
            <span className={s.network}>{rehearsal ? "Fork" : "Sepolia"} {version}</span>
          )}
        </div>
        {!docsOnly && (
          <>
            <button
              className={s.toggle}
              ref={searchButton}
              type="button"
              aria-label="Search"
              aria-controls="market-search"
              aria-expanded={searching}
              onClick={() => setSearching(!searching)}
            >
              <HeaderIcon icon={searching ? "close" : "search"} />
            </button>
            <Search expanded={searching} onNavigate={close} />
            <nav id="market-navigation" className={s.links} aria-label="Market">
              <Link href="/" onNavigate={close}
                aria-current={["/", "/listings", "/offers", "/actions", "/collections"].includes(path) ? "page" : undefined}>Browse</Link>
              <Link href="/sell" onNavigate={close} aria-current={path === "/sell" ? "page" : undefined}>Sell</Link>
            </nav>
            {rehearsal ? <span>Read only</span> : demo ? <><Link href="/account">Account</Link><WalletPicker /></> : <ConnectButton.Custom>
              {({ mounted, account, chain, openChainModal, openConnectModal }) =>
                !mounted || !account || !chain ? (
                  <Button className={s.accountButton} disabled={!mounted} onClick={openConnectModal}>
                    Connect
                  </Button>
                ) : chain.unsupported || chain.id !== CHAIN_ID ? (
                  <Button className={s.accountButton} onClick={openChainModal}>Switch network</Button>
                ) : (
                  <Button className={s.accountButton} variant="secondary" href={marketPath(d, "/account")}>
                    <span data-name={account.ensName ? "" : undefined}>{account.ensName || short(account.address)}</span>
                  </Button>
                )
              }
            </ConnectButton.Custom>}
          </>
        )}
      </header>
      {demo && (
        <div className={s.sandbox}>
          <Link href="/studio">Print studio ↗</Link>
          <span>Local Anvil · Test ETH only</span>
        </div>
      )}
      {dual && version === "1.0.0" && (
        <div className={s.previous}>
          <span>Market 1.0.0 · Your orders, receipts and balance stay here.</span>
          <Link href="/1.1.0">Open 1.1.0 ↗</Link>
        </div>
      )}
      <main className="page">{children}</main>
      <footer className={s.bottom}>
        <nav aria-label="More" className={s.footerLinks}>
          {!docsOnly && <Link href="/help">About Market</Link>}
          <Link href="/docs">Market docs</Link>
          {!docsOnly && <Link href="/activity">Activity</Link>}
          {!docsOnly && CHAIN_ID === 11155111 && <Link href="/prints">Test NFTs</Link>}
        </nav>
        {!docsOnly && (
          <>
            {dual && <Link href={"/" + other + (path === "/yours" || path === "/account" ? "/yours" : "")}>Market {other} ↗</Link>}
            {previousMarket && <a href={previousMarket}>Market 1.1.0 ↗</a>}
            {CHAIN_ID !== 11155111 && <span>{CHAIN_ID === 31337 ? "Local Anvil" : CHAIN_ID === 1 ? (rehearsal ? "Ethereum fork" : "Ethereum") + (version ? " " + version : "") : "Chain " + CHAIN_ID}</span>}
          </>
        )}
      </footer>
    </div>
  );
}
