"use client";

import { rehearsal } from "@/lib/mainnet";

import { useSearchParams } from "next/navigation";
import { demo } from "@/lib/localDemo";
import Link, { MarketContext, useDeployment } from "./MarketLink";
import { isV110, marketPath, marketRoute } from "@/lib/marketRelease";
import dynamic from "next/dynamic";
import { CHAIN_ID } from "@/lib/env";
import { useAccount } from "wagmi";
import { isAddress, zeroAddress, maxUint256 } from "viem";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { Button, Hero } from "@/components/ui";
import { Detail } from "./Detail";
import { Sell } from "./Sell";
import { Create } from "./Create";
import { Browse, Collections, Token } from "./Browse";
import { NativeFrame } from "./NativeFrame";
import { Receipt } from "./Account";
import { deployment } from "./useMarket";
import { receiptStart } from "./data";
import s from "./Market.module.css";

const Studio = dynamic(() => import("./Studio"));
const Prints = dynamic(() => import("./Prints"));

function Screen({ path }: { path: string[] }) {
  const { address } = useAccount();
  const d = useDeployment();
  const { openConnectModal } = useConnectModal();
  const search = useSearchParams().get("name")?.trim();
  const [route = "", key = "", token = ""] = path;
  if (rehearsal && ["sell", "yours", "positions"].includes(route))
    return <p className={s.notice}>This fork is read only. <Link href="/actions">Browse Actions</Link></p>;
  if (demo && path.length === 1 && route === "studio") return <Studio studio={demo} />;
  if (CHAIN_ID === 11155111 && route === "prints" && path.length <= 2)
    return <Prints collection={key} />;
  if (path.length <= 1) {
    switch (route) {
      case "":
      case "listings":
        return <Browse section="listings" />;
      case "offers":
      case "activity":
        return <Browse section={route} />;
      case "actions":
        if (search && (!d || !isV110(d)))
          return <Hero><h1 className={s.title}>Name search is unavailable here</h1><Link href="/actions">Browse Actions</Link></Hero>;
        return <Browse key={search} section="actions" search={search || undefined} />;
      case "collections":
        return <Collections />;
      case "yours":
      case "positions":
        return address ? (
          <Browse section="account" owner={address} />
        ) : (
          <>
            <Hero>
              <h1 className={s.title}>Yours</h1>
              <Button onClick={openConnectModal}>Connect wallet</Button>
            </Hero>
            <p className={s.notice}>Connect to see your Actions, manage offers and withdraw proceeds.</p>
          </>
        );
      case "create":
        return (
          <div className="gutter">
            <Create />
          </div>
        );
      case "sell":
        return (
          <div className={s.sell}>
            <Sell />
          </div>
        );
      case "faq":
        return (
          <div className={s.notice}>
            <Link href="/docs">How Market works</Link>
          </div>
        );
    }
  }
  if (path.length === 2 && /^\d{1,78}$/.test(key)) {
    const id = BigInt(key);
    if (route === "action" && id > 0n && id < receiptStart)
      return (
        <div className="gutter">
          <Detail id={id} />
        </div>
      );
    if (route === "receipt" && id >= receiptStart && id <= maxUint256) return <Receipt id={id} />;
  }
  if (isAddress(key) && key !== zeroAddress) {
    if (path.length === 2) {
      if (route === "a") return <Browse section="account" owner={key} />;
      if (route === "c") return <Browse section="collection" collection={key} />;
      if (route === "lookup")
        return (
          <>
            <Hero>
              <h1 className={s.title}>Find address</h1>
            </Hero>
            <p className={s.notice}>{key}</p>
            <div className={"gutter " + s.actions}>
              <Button href={marketPath(d, "/a/" + key)}>Account</Button>
              <Button href={marketPath(d, "/c/" + key)}>NFT collection</Button>
              <Button href={marketPath(d, "/action/" + BigInt(key))}>Action contract</Button>
            </div>
          </>
        );
    }
    if (path.length === 3 && route === "c" && /^\d{1,78}$/.test(token) && BigInt(token) <= maxUint256)
      return <Token collection={key} tokenId={String(BigInt(token))} />;
  }
  return (
    <p className={s.notice}>
      Page not found. <Link href="/">Browse listings</Link>
    </p>
  );
}

export function Market({ path }: { path: string[] }) {
  const { address } = useAccount();
  let error = "";
  let d;
  try {
    ({ d, path } = marketRoute(deployment(), path));
  } catch (e) {
    error = e instanceof Error ? e.message : "Missing V1 deployment.";
  }
  return (
    <MarketContext.Provider key={d?.market} value={d}>
    <NativeFrame>
      {error ? (
        <p role="alert" className={s.notice}>
          Market unavailable. {error}
        </p>
      ) : (
        <Screen key={(path[0] === "create" || path[0] === "action" ? "" : address) + ":" + path.join("/")} path={path} />
      )}
    </NativeFrame>
    </MarketContext.Provider>
  );
}
