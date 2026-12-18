"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { isAddress, zeroAddress, maxUint256 } from "viem";
import { Button, Logo } from "@/components/ui";
import { CHAIN_ID } from "@/lib/env";
import { short, hrefFor } from "./data";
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
        name="query"
        autoComplete="off"
        aria-label="Find an Action, receipt, wallet or NFT"
        placeholder="ID, address or collection #NFT"
        onChange={() => setError("")}
      />
      <button>Find</button>
      {error && <small role="alert">{error}</small>}
    </form>
  );
}

export function NativeFrame({ children }: { children: ReactNode }) {
  const path = usePathname().replace(/^\/v1(?=\/|$)/, "") || "/";
  const docsOnly = process.env.NEXT_PUBLIC_DOCS_ONLY === "1";
  return (
    <div className={s.shell}>
      <header className={s.header}>
        <Logo />
        {CHAIN_ID === 11155111 && <span className={s.network}>Sepolia</span>}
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
            <ConnectButton.Custom>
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
            </ConnectButton.Custom>
          </>
        )}
      </header>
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
