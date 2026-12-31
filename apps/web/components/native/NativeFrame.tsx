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

const links = [
  ["Sell", "/sell"],
  ["Activity", "/activity"],
  ["Yours", "/yours"],
] as const;

function HeaderIcon({ icon }: { icon: "search" | "menu" | "close" }) {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
      {icon === "search" && <circle cx="8" cy="8" r="6" />}
      <path d={icon === "search" ? "M12.5 12.5 18 18" : icon === "close" ? "M3 3L17 17M17 3L3 17" : "M1 4H19M1 10H19M1 16H19"} />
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

export function NativeFrame({ children }: { children: ReactNode }) {
  const path = usePathname().replace(/^\/v1(?=\/|$)/, "").replace(/^\/1\.[01]\.0(?=\/|$)/, "") || "/";
  const d = useDeployment() ?? (ethereum && fromManifest(ethereum));
  const version = d && releaseManifest(d)?.version;
  const dual = CHAIN_ID === 11155111 && process.env.NEXT_PUBLIC_PREVIOUS_INDEXER_URL && version && process.env.NEXT_PUBLIC_MARKET_DUAL === "1";
  const other = d && isV110(d) ? "1.0.0" : "1.1.0";
  const docsOnly = process.env.NEXT_PUBLIC_DOCS_ONLY === "1";
  const [panel, setPanel] = useState<"search" | "menu">();
  const searchButton = useRef<HTMLButtonElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const close = () => setPanel(undefined);
  return (
    <div className={s.shell}>
      <header
        className={s.header}
        data-panel={panel}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !panel) return;
          event.preventDefault();
          (panel === "search" ? searchButton : menuButton).current?.focus();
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
              aria-expanded={panel === "search"}
              onClick={() => setPanel(panel === "search" ? undefined : "search")}
            >
              <HeaderIcon icon={panel === "search" ? "close" : "search"} />
            </button>
            <button
              className={s.toggle}
              ref={menuButton}
              type="button"
              aria-label="Menu"
              aria-controls="market-navigation"
              aria-expanded={panel === "menu"}
              onClick={() => setPanel(panel === "menu" ? undefined : "menu")}
            >
              <HeaderIcon icon={panel === "menu" ? "close" : "menu"} />
            </button>
            <Search expanded={panel === "search"} onNavigate={close} />
            <nav id="market-navigation" className={s.links} aria-label="Market">
              {links.map(([label, href]) => (
                <Link key={href} href={href} onNavigate={close} aria-current={path === href ? "page" : undefined}>
                  {label}
                </Link>
              ))}
              {CHAIN_ID === 11155111 && <Link href="/prints" onNavigate={close} aria-current={path.startsWith("/prints") ? "page" : undefined}>Test NFTs</Link>}
            </nav>
            {rehearsal ? <span>Read only</span> : demo ? <WalletPicker /> : <ConnectButton.Custom>
              {({ mounted, account, chain, openChainModal, openAccountModal, openConnectModal }) =>
                !mounted || !account || !chain ? (
                  <Button className={s.accountButton} disabled={!mounted} onClick={openConnectModal}>
                    Connect
                  </Button>
                ) : chain.unsupported || chain.id !== CHAIN_ID ? (
                  <Button className={s.accountButton} onClick={openChainModal}>Switch network</Button>
                ) : (
                  <Button className={s.accountButton} variant="secondary" onClick={openAccountModal}>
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
        {!docsOnly && <Link href="/help">How it works</Link>}
        <Link href="/docs">Market docs</Link>
        {!docsOnly && (
          <>
            {dual && <Link href={"/" + other + (path === "/yours" ? "/yours" : "")}>Market {other} ↗</Link>}
            {CHAIN_ID !== 11155111 && <span>{CHAIN_ID === 31337 ? "Local Anvil" : CHAIN_ID === 1 ? (rehearsal ? "Ethereum fork" : "Ethereum") + (version ? " " + version : "") : "Chain " + CHAIN_ID}</span>}
          </>
        )}
      </footer>
    </div>
  );
}
