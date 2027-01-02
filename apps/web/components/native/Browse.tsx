"use client";

import Link from "./MarketLink";
import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { backTo, rememberIntent, type TradeIntent } from "./tradeIntent";
import { useAccount } from "wagmi";
import { useAccountModal } from "@rainbow-me/rainbowkit";
import { useQuery } from "@tanstack/react-query";
import { type Address, erc721Abi, isAddressEqual } from "viem";
import { native } from "@market/protocol";
import { Button, Hero, TokenMedia, Toolbar } from "@/components/ui";
import { marketView } from "@/lib/marketView";
import { useMarket } from "./useMarket";
import { isRelease, marketPath } from "@/lib/marketRelease";
import { History } from "./History";
import { type PositionFilter } from "./portfolio";
import { Transfers } from "./Transfers";
import { Claim, Credits, Deposit } from "./Account";
import { expiry } from "./Trade";
import { actionLabel, unavailable, useBook, useToken, useCollections, amount, short, hrefFor, type Item } from "./data";
import s from "./Market.module.css";
import styles from "./Discovery.module.css";
import itemStyles from "./Action.module.css";

type IndexQuery = ReturnType<typeof useBook> | ReturnType<typeof useCollections>;

export function IndexError({ q }: { q: IndexQuery }) {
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

const shows = [["listings", "Listed", "/", "Listings"], ["offers", "With offers", "/offers", "Offers"],
  ["actions", "Everything", "/actions", "Everything"], ["collections", "Collections", "/collections", "Collections"]] as const;
function Title({ active }: { active: string }) {
  return (
    <Hero className={styles.hero}>
      <div>
        <h1 className={s.title}>{shows.find(([key]) => key === active)?.[3] ?? "Listings"}</h1>
        {active === "listings" && <p className={s.intro}>
          Buy and sell NFTs and Actions on Ethereum. An Action lets whoever holds it make one specific contract call,
          like minting a print or changing a setting. <Link href="/help">About Market</Link>
        </p>}
      </div>
    </Hero>
  );
}
// Availability is a filter on one list, not a separate destination. Each choice keeps its own link.
function Availability({ active, type }: { active: string; type?: string }) {
  const { d } = useMarket();
  const router = useRouter();
  return (
    <>
      <select aria-label="Show" value={active} onChange={e => {
        const href = shows.find(([key]) => key === e.target.value)![2];
        router.push(marketPath(d, href + (type && e.target.value !== "collections" ? "?type=" + type : "")));
      }}>
        {shows.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </>
  );
}

export function Collections() {
  const q = useCollections();
  return <>
    <Title active="collections" />
    <Toolbar className={styles.toolbar} left={<div className={s.controls}><Availability active="collections" /></div>} />
    {q.isPending && !unavailable(q) && <p className={s.notice}>Loading…</p>}
    <IndexError q={q} />
    {q.data?.pages[0]?.items.length === 0 && <p className={s.notice}>No collections yet. <Link href="/sell">List an NFT</Link></p>}
    {q.data?.pages.flatMap(p => p.items).map(i =>
      <Collection key={i.collection} address={i.collection} count={i.count} listed={i.listed} />)}
    <Pager q={q} />
  </>;
}

let previous: { path: string; top: number } | undefined;

function urgency(i: Item, owner: Address) {
  const mine = (o: { maker: Address }) => isAddressEqual(o.maker, owner);
  const held = BigInt(i.balance) > 0n;
  if (held && i.live && i.bids.some(o => !mine(o))) return 0;
  if (!i.live && i.bids.some(mine)) return 1;
  if (held && i.live && i.collection && !i.asks.some(mine)) return 2;
  if (held && i.live) return 3;
  return 4;
}

export function Position({ item: i, owner, mine, section, from, selling, show }: {
  item: Item; owner?: Address; mine: boolean; section: Section | "search"; from: string;
  selling: boolean; show: string;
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
  const offers = section === "offers" || show === "received";
  const cost = BigInt(i.valuePerUnit);
  const url = hrefFor(i.id) + "?from=" + encodeURIComponent(from);
  const save = () => { previous = { path: from, top: window.scrollY }; };
  const actions: [TradeIntent, string][] = [];
  if (mine) {
    if (i.live && held) {
      if (!selling && !(i.collection && listing)) actions.push(i.collection ? ["collect", "Collect NFT"] : ["use", "Use Action"]);
      actions.push(listing ? ["edit", "Edit price"] : ["list", "List for sale"]);
      if (listing) actions.push(["cancel", "Cancel listing"]);
      if (incoming) actions.push(["accept", "Accept offer"]);
    }
    if (offer && !selling) {
      if (i.live) actions.push(["offer", "Edit offer"]);
      actions.push(["cancelOffer", "Cancel offer"]);
    }
  }
  if (section === "offers" && address && held && bid && !isAddressEqual(address, bid.maker)) actions.push(["accept", "Accept offer"]);
  const shownBid = show === "offers" ? offer : offers && incoming ? incoming : bid;
  return (
    <div className={styles.entry}>
      <Link className={styles.row} data-text-only={!i.collection ? true : undefined}
        href={url} onClick={save}>
        <span className={s.item}>
          {i.collection && <TokenMedia nft={i.collection} tokenId={i.tokenId!} size={48} src={data?.image ?? null} alt="" />}
          <span>
            <strong><bdi>{label}</bdi></strong>
            {i.collection && <small><bdi>{collection?.name || short(i.collection)}</bdi></small>}
            {!i.collection && i.description && <small className={s.summary} dir="auto">{i.description}</small>}
            {!i.consumable && <small>Reusable</small>}
            {i.live && i.deadline !== "0" && <small>Expires {expiry(BigInt(i.deadline))}</small>}
            {owner && held && i.totalSupply !== "1" && <small>{i.balance} held</small>}
            {listing && i.live && <small>{listing.quantity !== "1" ? "Listed " + listing.quantity + " at " : "Listed for "}<strong>{amount(listing.price)}</strong>{listing.quantity !== "1" && " each"}</small>}
            {owner && offer && <small>{show !== "offers" && "Your offer · "}{offer.quantity !== "1" && "Offer for " + offer.quantity + " · "}{amount(BigInt(offer.quantity) * BigInt(offer.price))} held</small>}
          </span>
        </span>
        <span className={styles.prices}>
          {!i.live ? <>{i.totalSupply === "0" ? i.collection ? "Delivered" : "Used" : "Expired"}
            {offer && <small>Cancel your offer to get {amount(BigInt(offer.quantity) * BigInt(offer.price))} back</small>}</>
            : owner && offer && (show === "offers" || !held) ? <><strong>{amount(offer.price)}</strong>{offer.quantity !== "1" && " each"}</>
            : offers && shownBid ? <>{show === "received" ? "Offer" : "Top offer"} <strong>{amount(shownBid.price)}</strong>{shownBid.quantity !== "1" && <> each<small>For up to {shownBid.quantity}</small></>}</>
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

// Receipts sit under the activity of the Action that issued them.
function ItemReceipts({ id }: { id: string }) {
  const { address } = useAccount();
  const claims = useBook({ id }, "receipts", false);
  const receipts = claims.data?.pages.flatMap(p => p.receipts) ?? [];
  return (
    <>
      {receipts.map((r) => (
        <div key={r.id} className={s.line}>
          <Link className={s.minor} href={hrefFor(r.id)} title={"Receipt #" + r.id}>Receipt · #…{r.id.slice(-8)}</Link>
          <span>{r.claimed ? "Claimed" : "Not claimed"}</span>
          {address && !r.claimed && isAddressEqual(r.holder, address) && <Claim id={BigInt(r.id)} />}
        </div>
      ))}
      <Pager q={claims} label="Load more receipts" />
    </>
  );
}

// Each section has its own cursor. A holdings filter must not reset receipt or activity pages.
// When the inventory already reports an outage, these sections stay quiet until they have data.
function AccountHistory({ owner, me, quiet }: { owner: Address; me: boolean; quiet: boolean }) {
  const claims = useBook({ account: owner }, "receipts");
  const events = useBook({ account: owner }, "activity");
  const receipts = claims.data?.pages.flatMap(p => p.receipts) ?? [];
  return (
    <>
      {(receipts.length > 0 || (!quiet && (claims.error || unavailable(claims))) || claims.hasNextPage) && <h2 className={s.section}>Collectible receipts</h2>}
      {receipts.map((r) => (
        <div key={r.id} className={s.line}>
          <Link className={s.minor} href={hrefFor(r.id)} title={"Receipt #" + r.id}>
            <bdi>{r.name || (r.collection ? short(r.collection) + " #" + r.tokenId : "Receipt")}</bdi>
            {" · #…" + r.id.slice(-8)}
          </Link>
          <span>{r.balance === "1" ? "You own it" : r.claimed ? "Claimed" : "Not claimed"}</span>
          {me && !r.claimed && isAddressEqual(r.holder, owner) && <Claim id={BigInt(r.id)} />}
        </div>
      ))}
      {claims.isPending && !unavailable(claims) && !quiet && <p className={s.notice}>Loading…</p>}
      {!quiet && <IndexError q={claims} />}
      <Pager q={claims} label="Load more receipts" />
      {(events.data?.pages.some(p => p.activity.length) || (!quiet && (events.error || unavailable(events))) || events.hasNextPage) && (
        <>
          <h2 className={s.section}>Activity</h2>
          {!quiet && <IndexError q={events} />}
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
  const { openAccountModal } = useAccountModal();
  const { d } = useMarket();
  const params = useSearchParams();
  const pathname = usePathname().replace(/^\/v1(?=\/|$)/, "").replace(/^\/1\.\d+(?:\.\d+)?(?=\/|$)/, "") || "/";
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
  const sort = ["highest", "lowest"].includes(params.get("sort") ?? "") ? params.get("sort")! : "newest";
  const scope = ["other", "nft"].includes(params.get("type") ?? "") ? params.get("type")! : "all";
  const discover = section === "actions" || section === "collection";
  const includePast = params.has("past") ? params.get("past") === "1" : !!search || tokenId !== undefined;
  const history = section === "activity" || section === "detail";
  const main = section === "listings" || section === "offers" || section === "actions";
  // One inventory. "show" narrows it. Old ?tab= links land on the same filter.
  const legacy = owner ? params.get("tab") : null;
  const requested = owner ? params.get("show") ?? (legacy === "history" ? "" : legacy) : null;
  const show = !selling && requested && ["listed", "offers", "received"].includes(requested) ? requested : "";
  const filter = params.get("filter");
  const position = !show && filter === "nfts" ? "nfts" : show === "offers" && filter === "release" ? "release" : undefined;
  const q = useBook({
    ...(section === "listings" ? { listed: "1", sort: sort === "newest" && isRelease(d) ? "recent" : sort }
      : section === "offers" ? { offered: "1" } : discover && !includePast || selling ? { live: "1" } : {}),
    ...(search ? { name: search } : {}),
    ...(scope !== "all" && !history ? { type: scope } : {}),
    ...(id ? { id } : {}),
    ...(owner ? { account: owner, ...(isRelease(d) && (position || show || selling) ? { position: position || show || "owned" } : {}) }
      : section === "offers" && address && isRelease(d) ? { viewer: address } : {}),
    ...(collection ? { collection } : {}),
    ...(tokenId ? { tokenId } : {}),
  }, history ? "activity" : "items");
  const { data } = useToken(collection ?? null, tokenId ?? null);
  const pages = q.data?.pages;
  const items = (pages?.flatMap(p => p.items) ?? []).filter(i => {
    if (!owner || isRelease(d)) return true;
    const mine = (o: { maker: Address }) => isAddressEqual(owner, o.maker);
    if (show === "listed") return i.live && i.asks.some(mine);
    if (show === "received") return i.live && BigInt(i.balance) > 0n && i.bids.some(o => !mine(o));
    if (show === "offers") return i.bids.some(mine);
    return BigInt(i.balance) > 0n || (!selling && (i.asks.some(mine) || i.bids.some(mine)));
  });
  // Things that need the owner come first, within what has loaded.
  if (me) items.sort((a, b) => urgency(a, owner!) - urgency(b, owner!));
  useEffect(() => {
    if (previous?.path !== from || !pages) return;
    const y = previous.top;
    const frame = requestAnimationFrame(() => { window.scrollTo(0, y); previous = undefined; });
    return () => cancelAnimationFrame(frame);
  }, [pages, from]);
  const received = pages?.[0]?.portfolio?.received;
  const onFilter = (next: PositionFilter) => change(next === "offers"
    ? { show: show === "offers" && !position ? "" : "offers", filter: "", tab: "", type: "" }
    : { show: next === "release" ? "offers" : "", filter: next === position ? "" : next, tab: "", type: "" });
  const showControls = !history && !selling && (items.length > 0 || scope !== "all" || position || show || discover || main);
  return (
    <>
      {main && <Title active={section} />}
      {!main && section !== "detail" && !selling && (
        <Hero>
          <h1 className={s.title}>
            {owner ? short(owner) : collection ? data?.name || short(collection) + (tokenId ? " #" + tokenId : "") : "Activity"}
          </h1>
          {me && <button type="button" className={s.minor} onClick={openAccountModal}>Copy address or disconnect</button>}
        </Hero>
      )}
      {search && <p className={s.notice}>Actions named “<bdi>{search}</bdi>” · <Link href="/actions">Clear</Link></p>}
      {owner && !selling && <>
        {!me && <p className={s.notice + " " + styles.address}>{owner}</p>}
        <Credits key={owner + ":" + address} owner={owner} portfolio={pages?.[0]?.portfolio}
          indexedCredit={pages?.[0]?.credit} stale={!!q.error}
          filter={position ?? (show === "offers" ? "offers" : undefined)} onFilter={onFilter} />
        {me && received && Number(received) > 0 && show !== "received" &&
          <p className={s.notice}><Link href={path({ show: "received", filter: "", tab: "" })}>Offers on {received} {received === "1" ? "item" : "items"} ↗</Link></p>}
      </>}
      {collection && <div className={s.line}>
        <span>{collection}</span>
        <Link className={s.minor} href={"/sell?nft=" + collection + (tokenId ? "&id=" + tokenId : "")}>Sell an NFT</Link>
      </div>}
      {showControls && (
        <Toolbar className={styles.toolbar} left={
          <div className={s.controls}>
            {main && <Availability active={section} type={scope === "all" ? undefined : scope} />}
            {owner && !selling && !position && (
              <select aria-label="Show" value={show} onChange={e => change({ show: e.target.value, filter: "", tab: "" })}>
                <option value="">Everything</option><option value="listed">Listed</option>
                <option value="offers">Offers you made</option><option value="received">Offers received</option>
              </select>
            )}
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
          </div>
        } />
      )}
      {q.isPending && !unavailable(q) && <p role="status" className={s.notice}>Loading…</p>}
      <IndexError q={q} />
      {pages && <>
        {!history && <>
          <div>
            {items.map(i => <Position key={i.id} item={i} section={section} owner={owner} mine={me}
              from={from} selling={selling} show={show} />)}
          </div>
          {!items.length && !q.hasNextPage && <div className={s.empty}>
            <p>{scope !== "all" || position ? "No matches for this filter."
              : section === "offers" ? "No open offers." : section === "listings" ? "No open listings."
              : discover && !includePast ? "No live Actions. Include past Actions to see earlier activity."
              : owner ? show === "offers" ? "No open offers." : show === "received" ? "No offers received."
              : show === "listed" ? "No listings." : selling ? "No Actions or listed NFTs yet." : "Nothing here yet." : "No matching Actions."}</p>
            <div className={s.actions}>
              {scope !== "all" || position ? <button className={s.minor} onClick={() => change({ type: "", filter: "" })}>Clear filter</button>
              : section === "listings" ? <><Link href="/sell">Sell</Link><Link href="/actions">Show unlisted</Link></>
              : section === "offers" ? <Link href="/actions">Find an item to make an offer</Link>
              : selling ? null
              : me && show === "listed" ? <Link href="/sell">Sell</Link> : <Link href="/">Browse listings</Link>}
            </div>
          </div>}
        </>}
        {history && <History pages={pages} id={id} />}
        {section === "detail" && id && <ItemReceipts id={id} />}
        <Pager q={q} />
      </>}
      {me && !selling && <>
        <Deposit owner={owner} />
        <Transfers />
      </>}
      {owner && !selling && <AccountHistory owner={owner} me={me} quiet={!q.data && (!!q.error || unavailable(q))} />}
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
    <div className="gutter"><OutsideNFT collection={collection} tokenId={tokenId} /></div>
  </>;
}

// The item page for an NFT that isn't in Market: what it is, who owns it, how to sell it.
function OutsideNFT({ collection, tokenId }: { collection: Address; tokenId: string }) {
  const { d, pub, account } = useMarket();
  const back = backTo(useSearchParams().get("from"));
  const meta = useToken(collection, tokenId);
  const collectionMeta = useToken(collection, null).data;
  const holder = useQuery({
    queryKey: ["market-v1", "nft-owner", d.chainId, collection, tokenId],
    queryFn: () => pub.readContract({ address: collection, abi: erc721Abi, functionName: "ownerOf", args: [BigInt(tokenId)] }),
    staleTime: 60_000,
    retry: false,
  });
  // Earlier Market items for this NFT keep their history and receipts.
  const past = (useBook({ collection, tokenId }, "items", false).data?.pages.flatMap(p => p.items) ?? []);
  const title = meta.data?.name || "NFT #" + tokenId;
  const owned = !!account && !!holder.data && isAddressEqual(holder.data, account);
  const sell = marketPath(d, "/sell?nft=" + collection + "&id=" + tokenId);
  const here = "/c/" + collection + "/" + tokenId;
  return (
    <article className={itemStyles.wrap}>
      <Link className={itemStyles.back} href={back}>{back === "/" ? "← Listings" : "← Back"}</Link>
      <div className={itemStyles.layout}>
        <div className={itemStyles.stack}>
          {meta.data?.image ? <TokenMedia natural src={meta.data.image} alt={title} />
            : !meta.isLoading && <p>NFT image unavailable</p>}
          <p className={itemStyles.mono}>
            <Link href={"/c/" + collection} title={collection}><bdi>{collectionMeta?.name || "Collection"}</bdi> · {short(collection)}</Link>
            {" · "}#{tokenId}
          </p>
        </div>
        <div className={itemStyles.stack}>
          <div className={itemStyles.intro}>
            <div className={itemStyles.kicker}>Not in Market</div>
            <h1><bdi>{title}</bdi></h1>
          </div>
          {holder.data && !owned && (
            <p className={itemStyles.hint}>Owner · <Link href={"/a/" + holder.data}>{short(holder.data)}</Link></p>
          )}
          {(owned || (!!account && holder.isError)) && (
            <div className={itemStyles.actions}>
              <Button size="medium" href={sell}>Sell this NFT</Button>
            </div>
          )}
        </div>
      </div>
      {past.length > 0 && (
        <details className={itemStyles.fold}>
          <summary>Earlier in Market</summary>
          {past.map(i => <Position key={i.id} item={i} section="collection" mine={false} from={here} selling={false} show="" />)}
        </details>
      )}
    </article>
  );
}
