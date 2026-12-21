"use client";

import { useAccount } from "wagmi";
import { actorKey, demo } from "@/lib/localDemo";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { isAddress, zeroAddress, maxUint256 } from "viem";
import { Button, Logo } from "@/components/ui";
import { CHAIN_ID } from "@/lib/env";
import { short, hrefFor } from "./data";
import field from "@/components/chrome/SearchField.module.css";
import s from "./Market.module.css";

const links = [
  ["Sell", "/sell"],
  ["Create", "/create"],
  ["Collections", "/collections"],
  ["Activity", "/activity"],
  ["Yours", "/yours"],
] as const;

function Search() {
  const router = useRouter();
  const [error, setError] = useState("");
  return (
    <form
      className={s.search}
      onSubmit={(e) => {
        e.preventDefault();
        const query = String(new FormData(e.currentTarget).get("query")).trim();
        if (/^\d{1,78}$/.test(query) && BigInt(query) > 0n && BigInt(query) <= maxUint256)
          return router.push(hrefFor(query));
        const parts = query.split(/[\s/#:]+/);
        const [address, id] = parts;
        if (address && isAddress(address) && address !== zeroAddress) {
          if (parts.length === 1) return router.push("/lookup/" + address);
          if (parts.length === 2 && id && /^\d{1,78}$/.test(id) && BigInt(id) <= maxUint256)
            return router.push("/c/" + address + "/" + id);
        }
        setError("Use a numeric ID, address or collection address #NFT.");
      }}
    >
      <input
        type="search"
        className={field.input}
        name="query"
        autoComplete="off"
        aria-invalid={!!error}
        aria-describedby={error ? "search-error" : undefined}
        aria-label="Find an Action, receipt, wallet or NFT"
        placeholder="Search ID, address, or NFT"
        onChange={() => setError("")}
      />
      <button type="submit" aria-label="Find">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="8" cy="8" r="6" />
          <path d="M12.5 12.5 18 18" />
        </svg>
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
  const path = usePathname().replace(/^\/v1(?=\/|$)/, "") || "/";
  const current = demo?.fork?.machines.find(m => path === "/action/" + BigInt(m.action));
  const docsOnly = process.env.NEXT_PUBLIC_DOCS_ONLY === "1";
  return (
    <div className={s.shell}>
      <header className={s.header}>
        <div className={s.brand}>
          <Logo />
          {CHAIN_ID === 11155111 && <span className={s.network}>Sepolia</span>}
        </div>
        {!docsOnly && (
          <>
            <Search />
            <nav className={s.links}>
              {CHAIN_ID === 11155111 && <Link href="/prints" aria-current={path.startsWith("/prints") ? "page" : undefined}>Test NFTs</Link>}
              {links.map(([label, href]) => (
                <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
                  {label}
                </Link>
              ))}
            </nav>
            {demo ? <WalletPicker /> : <ConnectButton.Custom>
              {({ mounted, account, chain, openChainModal, openAccountModal, openConnectModal }) =>
                !mounted || !account || !chain ? (
                  <Button disabled={!mounted} onClick={openConnectModal}>
                    Connect
                  </Button>
                ) : chain.unsupported || chain.id !== CHAIN_ID ? (
                  <Button onClick={openChainModal}>Switch network</Button>
                ) : (
                  <Button variant="secondary" onClick={openAccountModal}>
                    {account.ensName || short(account.address)}
                  </Button>
                )
              }
            </ConnectButton.Custom>}
          </>
        )}
      </header>
      {demo && (
        <div className={s.sandbox}>
          {demo.fork ? (
            <Link href={current ? "/machines?id=" + current.tokenId : "/machines"}>
              {current ? "Machine #" + current.tokenId : "Machines"} ↗
            </Link>
          ) : <Link href="/studio">Print studio ↗</Link>}
          <span>{demo.fork ? "Local mainnet fork" : "Local Anvil"} · Test ETH only</span>
        </div>
      )}
      <main className="page">{children}</main>
      <footer className={s.bottom}>
        <Link href="/docs">Market V1 docs</Link>
        {!docsOnly && (
          <>
            <Link href="/native-preview">Transaction inspector</Link>
            <span>{CHAIN_ID === 31337 ? "Local Anvil" : CHAIN_ID === 11155111 ? "Sepolia testnet" : CHAIN_ID === 1 ? "Ethereum" : "Chain " + CHAIN_ID}</span>
          </>
        )}
      </footer>
    </div>
  );
}
