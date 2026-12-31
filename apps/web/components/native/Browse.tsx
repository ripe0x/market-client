"use client";

import Link from "./MarketLink";
import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { rememberIntent, type TradeIntent } from "./tradeIntent";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { type Address, isAddressEqual } from "viem";
import { native } from "@market/protocol";
import { Button, GiantTabs, Hero, TokenMedia, Toolbar, ViewToggle, type View } from "@/components/ui";
import { marketView } from "@/lib/marketView";
import { useMarket } from "./useMarket";
import { isV110, marketPath } from "@/lib/marketRelease";
import { History } from "./History";
import { type PositionFilter } from "./portfolio";
import { Transfers } from "./Transfers";
import { Claim, Credits, Deposit } from "./Account";
import { expiry } from "./Trade";
import { actionLabel, unavailable, useBook, useToken, useCollections, amount, short, hrefFor, type Item } from "./data";
import s from "./Market.module.css";
import styles from "./Discovery.module.css";

type IndexQuery = ReturnType<typeof useBook> | ReturnType<typeof useCollections>;

function IndexError({ q }: { q: IndexQuery }) {
  const down = unavailable(q);
  if (!down && (!q.error || q.isFetchNextPageError)) return null;
  return (
    <div className={s.notice} role="alert">
      {(q.error ?? q.failureReason)?.message ?? "Market data is temporarily unavailable."}{" "}
      {q.data && "Showing the last successful update. "}
      <button className={s.minor} disabled={q.isFetching} onClick={() => q.refetch()}>
        {q.isFetching ? "Retrying…" : "Retry"}
      </button>
    </div>
  );
}

function Pager({ q, label = "Load more" }: { q: IndexQuery; label?: string }) {
  return (
    <>
      {q.isFetchNextPageError && <p className={s.notice} role="alert">{q.error.message}</p>}
      {q.hasNextPage && (
        <div className={s.more}>
          <Button disabled={q.isFetching} variant="secondary" onClick={() => q.fetchNextPage()}>
            {label}
          </Button>
        </div>
      )}
    </>
  );
}

function Collection({ address, count, listed }: { address: Address; count: number; listed?: number }) {
  const { data } = useToken(address, null);
  return (
    <Link href={"/c/" + address} className={s.line}>
      <span className={s.item}>
        <TokenMedia nft={address} size={48} />
        <strong><bdi>{data?.name || short(address)}</bdi></strong>
      </span>
      <span>
        {listed !== undefined ? listed + " listed" : count + (count === 1 ? " Action" : " Actions")}
      </span>
    </Link>
  );
}

function MarketplaceTabs({ active }: { active: string }) {
  const { d } = useMarket();
  return (
    <Hero className={styles.hero}>
      <GiantTabs className={s.tabs} tabs={[
        { label: "Listings", href: marketPath(d, "/"), active: active === "listings" || active === "actions" },
        { label: "Offers", href: marketPath(d, "/offers"), active: active === "offers" },
        { label: "Collections", href: marketPath(d, "/collections"), active: active === "collections" },
      ]} />
      <Link href="/sell" className={styles.create}>Sell</Link>
    </Hero>
  );
}

export function Collections() {
  const q = useCollections();
  return <>
    <MarketplaceTabs active="collections" />
    {q.isPending && !unavailable(q) && <p className={s.notice}>Loading…</p>}
    <IndexError q={q} />
    {q.data?.pages[0]?.items.length === 0 && <p className={s.notice}>No collections yet. <Link href="/sell">List an NFT</Link></p>}
    {q.data?.pages.flatMap(p => p.items).map(i =>
      <Collection key={i.collection} address={i.collection} count={i.count} listed={i.listed} />)}
    <Pager q={q} />
  </>;
}

let previous: { path: string; top: number } | undefined;

function Position({ item: i, grid, owner, mine, section, from, selling, tab }: {
  item: Item; grid: boolean; owner?: Address; mine: boolean; section: Section; from: string;
  selling: boolean; tab: string;
}) {
  const { data } = useToken(i.collection, i.tokenId);
  const collection = useToken(i.collection, null).data;
  const ask = i.asks[0], bid = i.bids[0];
  const maker = (o: { maker: Address }) => owner && isAddressEqual(o.maker, owner);
  const listing = i.asks.find(maker), offer = i.bids.find(maker);
  const held = BigInt(i.balance) > 0n;
  const incoming = held && i.bids.find(o => !maker(o));
  const label = i.collection ? data?.name || "NFT #" + i.tokenId : i.name || actionLabel(i.address);
  const { address } = useAccount();
  const offers = section === "offers" || tab === "received";
  const cost = BigInt(i.valuePerUnit);
  const url = hrefFor(i.id) + "?from=" + encodeURIComponent(from);
  const save = () => { previous = { path: from, top: window.scrollY }; };
  const actions: [TradeIntent, string][] = [];
  if (mine) {
    if (i.live && held && tab !== "offers") {
      if (tab !== "received") {
        if (!selling && tab !== "listed" && !(i.collection && listing)) actions.push(i.collection
          ? ["collect", "Collect NFT"] : ["use", "Use Action"]);
        actions.push(listing ? ["edit", "Edit price"] : ["list", "List for sale"]);
        if (listing) actions.push(["cancel", "Cancel listing"]);
      }
      if (incoming && bid && !maker(bid)) actions.push(["accept", "Accept offer"]);
    }
    if (offer && tab === "offers") {
      if (i.live) actions.push(["offer", "Edit offer"]);
      actions.push(["cancelOffer", "Cancel offer"]);
    }
  }
  if (section === "offers" && address && held && bid && !isAddressEqual(address, bid.maker)) actions.push(["accept", "Accept offer"]);
  const shownBid = tab === "offers" ? offer : offers && incoming ? incoming : bid;
  return (
    <div className={styles.entry}>
      <Link className={grid ? styles.card : styles.row} data-text-only={!i.collection ? true : undefined}
        href={url} onClick={save}>
        <span className={s.item}>
          {i.collection && <TokenMedia nft={i.collection} tokenId={i.tokenId!} size={grid ? undefined : 48} src={data?.image ?? null} alt="" />}
          <span>
            <strong><bdi>{label}</bdi></strong>
            {i.collection && <small><bdi>{collection?.name || short(i.collection)}</bdi></small>}
            {!i.collection && i.description && <small className={s.summary} dir="auto">{i.description}</small>}
            {!i.consumable && <small>Reusable</small>}
            {i.live && i.deadline !== "0" && <small>Expires {expiry(BigInt(i.deadline))}</small>}
            {owner && held && i.totalSupply !== "1" && <small>{i.balance} held</small>}
            {listing && i.live && <small>{listing.quantity !== "1" ? "Listed " + listing.quantity + " at " : "Listed for "}<strong>{amount(listing.price)}</strong>{listing.quantity !== "1" && " each"}</small>}
            {offer && tab === "offers" && <small>{offer.quantity !== "1" && "Offer for " + offer.quantity + " · "}{amount(BigInt(offer.quantity) * BigInt(offer.price))} held</small>}
          </span>
        </span>
        <span className={styles.prices}>
          {!i.live ? <>{i.totalSupply === "0" ? "Used" : "Expired"}
            {offer && <small>Cancel your offer to get {amount(BigInt(offer.quantity) * BigInt(offer.price))} back</small>}</>
            : tab === "offers" && offer ? <><strong>{amount(offer.price)}</strong>{offer.quantity !== "1" && " each"}</>
            : offers && shownBid ? <>{tab === "received" ? "Offer" : "Top offer"} <strong>{amount(shownBid.price)}</strong>{shownBid.quantity !== "1" && <> each<small>For up to {shownBid.quantity}</small></>}</>
            : owner && listing ? <>{incoming ? <>Offer <strong>{amount(incoming.price)}</strong></> : null}</>
            : ask ? <>
              {cost > 0n && "Buy and use "}{i.asks.length > 1 && "From "}
              <strong>{amount(BigInt(ask.price) + cost)}</strong>{i.totalSupply !== "1" && " each"}
              {i.totalSupply !== "1" && <small>{ask.quantity} available{i.asks.length > 1 && " at this price"}</small>}
              {incoming && <small>Offer {amount(incoming.price)}</small>}
            </> : bid ? <>Top offer <strong>{amount(bid.price)}</strong></> : "Unlisted"}
        </span>
      </Link>
      {!!actions.length && <div className={styles.manage}>
        {actions.map(([intent, text]) => <Link className={s.minor} key={intent} href={url + "&intent=" + intent}
          onClick={() => { save(); rememberIntent(i.id, intent); }}>{text}</Link>)}
      </div>}
    </div>
  );
}

// Each section has its own cursor. A holdings filter must not reset receipt or activity pages.
function AccountHistory({ owner, me }: { owner: Address; me: boolean }) {
  const claims = useBook({ account: owner }, "receipts");
  const events = useBook({ account: owner }, "activity");
  const receipts = claims.data?.pages.flatMap(p => p.receipts) ?? [];
  return (
    <>
      {(receipts.length > 0 || claims.error || unavailable(claims) || claims.hasNextPage) && <h2 className={s.section}>Collectible receipts</h2>}
      {receipts.map((r) => (
        <div key={r.id} className={s.line}>
          <Link className={s.minor} href={hrefFor(r.id)} title={"Receipt #" + r.id}>
            <bdi>{r.name || (r.collection ? short(r.collection) + " #" + r.tokenId : "Receipt")}</bdi>
            {" · #…" + r.id.slice(-8)}
          </Link>
          <span>{r.balance === "1" ? "Yours" : r.claimed ? "Claimed" : "Not claimed"}</span>
          {me && !r.claimed && isAddressEqual(r.holder, owner) && <Claim id={BigInt(r.id)} />}
        </div>
      ))}
      {claims.isPending && !unavailable(claims) && <p className={s.notice}>Loading…</p>}
      <IndexError q={claims} />
      <Pager q={claims} label="Load more receipts" />
      {(events.data?.pages.some(p => p.activity.length) || events.error || unavailable(events) || events.hasNextPage) && (
        <>
          <h2 className={s.section}>Activity</h2>
          <IndexError q={events} />
          {events.data && <History pages={events.data.pages} owner={owner} />}
        </>
      )}
      {events.data && !events.data.pages.some(p => p.activity.length) && !receipts.length && !claims.isPending && !events.hasNextPage && <p className={s.notice}>No activity yet.</p>}
      {events.isPending && !unavailable(events) && <p className={s.notice}>Loading…</p>}
      <Pager q={events} label="Load more activity" />
    </>
  );
}

type Section = "listings" | "offers" | "actions" | "activity" | "account" | "detail" | "collection";
export function Browse({ section, owner, collection, id, tokenId, search, selling = false }: {
  section: Section; owner?: Address; collection?: Address; id?: string; tokenId?: string;
  search?: string; selling?: boolean;
}) {
  const { address } = useAccount();
  const { d } = useMarket();
  const params = useSearchParams();
  const pathname = usePathname().replace(/^\/v1(?=\/|$)/, "").replace(/^\/1\.\d+\.\d+(?=\/|$)/, "") || "/";
  const router = useRouter();
  const path = (changes: Record<string, string> = {}) => {
    const next = new URLSearchParams(params);
    next.delete("localActor");
    for (const [key, value] of Object.entries(changes)) value ? next.set(key, value) : next.delete(key);
    return pathname + (next.size ? "?" + next : "");
  };
  const change = (values: Record<string, string>) => router.replace(marketPath(d, path(values)), { scroll: false });
  const from = path();
  const me = !!owner && !!address && isAddressEqual(owner, address);
  const view: View = params.get("view") === "grid" ? "grid" : "table";
  const sort = ["highest", "lowest"].includes(params.get("sort") ?? "") ? params.get("sort")! : "newest";
  const scope = ["other", "nft"].includes(params.get("type") ?? "") ? params.get("type")! : "all";
  const discover = section === "actions" || section === "collection";
  const includePast = params.has("past") ? params.get("past") === "1" : !!search || tokenId !== undefined;
  const history = section === "activity" || section === "detail";
  const main = section === "listings" || section === "offers" || section === "actions";
  const accountTab = owner ? params.get("tab") : null;
  const tab = selling ? "owned" : accountTab && ["listed", "offers", "received", "history"].includes(accountTab) ? accountTab : "owned";
  const filter = params.get("filter");
  const position = tab === "owned" && filter === "nfts" ? "nfts" : tab === "offers" && filter === "release" ? "release" : undefined;
  const q = useBook({
    ...(section === "listings" ? { listed: "1", sort: sort === "newest" && isV110(d) ? "recent" : sort }
      : section === "offers" ? { offered: "1" } : discover && !includePast || selling ? { live: "1" } : {}),
    ...(search ? { name: search } : {}),
    ...(scope !== "all" && !history ? { type: scope } : {}),
    ...(id ? { id } : {}),
    ...(owner ? { account: owner, ...(isV110(d) ? { position: position || (tab === "history" ? "owned" : tab) } : {}) }
      : section === "offers" && address && isV110(d) ? { viewer: address } : {}),
    ...(collection ? { collection } : {}),
    ...(tokenId ? { tokenId } : {}),
  }, history ? "activity" : "items");
  const { data } = useToken(collection ?? null, tokenId ?? null);
  const pages = q.data?.pages;
  const items = (pages?.flatMap(p => p.items) ?? []).filter(i => {
    if (!owner || isV110(d)) return true;
    const mine = (o: { maker: Address }) => isAddressEqual(owner, o.maker);
    if (tab === "listed") return i.live && i.asks.some(mine);
    if (tab === "received") return i.live && BigInt(i.balance) > 0n && i.bids.some(o => !mine(o));
    if (tab === "offers") return i.bids.some(mine);
    return BigInt(i.balance) > 0n;
  });
  useEffect(() => {
    if (previous?.path !== from || !pages) return;
    const y = previous.top;
    const frame = requestAnimationFrame(() => { window.scrollTo(0, y); previous = undefined; });
    return () => cancelAnimationFrame(frame);
  }, [pages, from]);
  const received = pages?.[0]?.portfolio?.received;
  const ownTab = (key: string) => path({ tab: key, filter: "", type: "" });
  const onFilter = (next: PositionFilter) => change({
    tab: next === "nfts" ? "owned" : "offers", type: "",
    filter: next === position || next === "offers" ? "" : next,
  });
  const showControls = !history && !selling && tab !== "history" && (items.length > 0 || scope !== "all" || position || discover);
  return (
    <>
      {main ? <MarketplaceTabs active={section} /> : section !== "detail" && !selling && (
        <Hero>
          <h1 className={s.title}>
            {owner ? me ? "Yours" : short(owner) : collection ? data?.name || short(collection) + (tokenId ? " #" + tokenId : "") : "Activity"}
          </h1>
        </Hero>
      )}
      {search && <p className={s.notice}>Actions named “<bdi>{search}</bdi>” · <Link href="/actions">Clear</Link></p>}
      {owner && !selling && <>
        {!me && <p className={s.notice + " " + styles.address}>{owner}</p>}
        <Credits key={owner + ":" + address} owner={owner} portfolio={pages?.[0]?.portfolio}
          indexedCredit={pages?.[0]?.credit} stale={!!q.error}
          filter={position ?? (tab === "offers" ? "offers" : undefined)} onFilter={onFilter} />
        {me && received && Number(received) > 0 && tab !== "received" &&
          <p className={s.notice}><Link href={ownTab("received")}>Offers on {received} {received === "1" ? "item" : "items"} ↗</Link></p>}
        <nav aria-label="Portfolio" className={styles.portfolio}>
          <GiantTabs tabs={["owned", "listed", "offers", "history"].map(key => ({
            href: marketPath(d, ownTab(key)), label: key === "listed" ? "Listings" : key[0]!.toUpperCase() + key.slice(1),
            active: key === tab || (key === "offers" && tab === "received"),
          }))} />
        </nav>
        {(tab === "offers" || tab === "received") && <nav aria-label="Offers" className={styles.directions}>
          <Link href={ownTab("offers")} aria-current={tab === "offers" ? "page" : undefined}>Made</Link>
          <Link href={ownTab("received")} aria-current={tab === "received" ? "page" : undefined}>Received</Link>
        </nav>}
      </>}
      {collection && <div className={s.line}>
        <span>{collection}</span>
        <Link className={s.minor} href={"/sell?nft=" + collection + (tokenId ? "&id=" + tokenId : "")}>Sell an NFT</Link>
      </div>}
      {showControls && (
        <Toolbar className={styles.toolbar} left={
          <div className={s.controls}>
            {!collection && !position && (
              <select aria-label="Asset type" value={scope} onChange={e => change({ type: e.target.value })}>
                <option value="all">All</option><option value="nft">NFTs</option><option value="other">Actions</option>
              </select>
            )}
            {owner && position && <button type="button" className={s.minor} onClick={() => change({ filter: "" })}>Clear filter ×</button>}
            {discover && <label className={s.includePast}>
              <input type="checkbox" aria-label="Include past Actions" key={String(includePast)} defaultChecked={includePast}
                onChange={e => change({ past: e.target.checked ? "1" : "0" })} />Include past
            </label>}
            {section === "listings" && <select aria-label="Sort listings" value={sort} onChange={e => change({ sort: e.target.value })}>
              <option value="newest">Newest listings</option><option value="lowest">Price ↑</option><option value="highest">Price ↓</option>
            </select>}
            {(section === "listings" || (section === "actions" && !search)) && <label className={s.includePast}>
              <input type="checkbox" checked={section === "listings"} onChange={e =>
                router.push(marketPath(d, (e.target.checked ? "/" : "/actions") + (scope === "all" ? "" : "?type=" + scope)))} />Listed only
            </label>}
          </div>
        } right={items.length > 0 ? <ViewToggle value={view} onChange={v => change({ view: v })} /> : null} />
      )}
      {q.isPending && !unavailable(q) && <p role="status" className={s.notice}>Loading…</p>}
      <IndexError q={q} />
      {owner && tab === "history" ? <AccountHistory owner={owner} me={me} /> : pages && <>
        {!history && <>
          <div className={view === "grid" ? s.grid : undefined}>
            {items.map(i => <Position key={i.id} item={i} section={section} owner={owner} mine={me} grid={view === "grid"}
              from={from} selling={selling} tab={tab} />)}
          </div>
          {!items.length && !q.hasNextPage && <div className={s.empty}>
            <p>{scope !== "all" || position ? "No matches for this filter."
              : section === "offers" ? "No open offers." : section === "listings" ? "No open listings."
              : discover && !includePast ? "No live Actions. Include past Actions to see earlier activity."
              : owner ? tab === "offers" ? "No open offers." : tab === "received" ? "No offers received."
              : tab === "listed" ? "No listings." : selling ? "No Actions or listed NFTs yet." : "Nothing here yet." : "No matching Actions."}</p>
            <div className={s.actions}>
              {scope !== "all" || position ? <button className={s.minor} onClick={() => change({ type: "", filter: "" })}>Clear filter</button>
              : section === "listings" ? <><Link href="/sell">Sell</Link><Link href="/actions">Show unlisted</Link></>
              : section === "offers" ? <Link href="/actions">Find an item to make an offer</Link>
              : selling ? null
              : me && tab === "listed" ? <Link href="/sell">Sell</Link> : <Link href="/">Browse listings</Link>}
            </div>
          </div>}
        </>}
        {history && <History pages={pages} id={id} />}
        <Pager q={q} />
      </>}
      {me && !selling && tab === "owned" && <details className={styles.advanced}>
        <summary>Advanced</summary>
        <Deposit owner={owner} />
        <Transfers />
      </details>}
    </>
  );
}

export function Token({ collection, tokenId }: { collection: Address; tokenId: string }) {
  const { d, pub } = useMarket();
  const router = useRouter();
  const q = useQuery({
    queryKey: ["market-v1", "nft", d.chainId, d.market, collection, tokenId],
    queryFn: () => marketView(d, "nft/" + collection + "?token=" + tokenId,
      () => native.discoverNativeNFT(pub, d, collection, BigInt(tokenId))),
    retry: false,
    gcTime: 0,
  });
  // Stay on the purchased Action after delivery clears the collection’s custody record.
  const id = q.data?.id;
  useEffect(() => {
    if (id) router.replace(marketPath(d, hrefFor(String(id))));
  }, [d, id, router]);
  if (q.isPending || id) return <div className={s.notice}>Loading…</div>;
  return <>
    {q.error && <p role="alert" className={s.notice}>Couldn’t check whether this NFT is in Market. <button className={s.minor} onClick={() => q.refetch()}>Retry</button></p>}
    <Browse section="collection" collection={collection} tokenId={tokenId} />
  </>;
}
