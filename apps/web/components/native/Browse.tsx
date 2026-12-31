"use client";

import Link from "./MarketLink";
import { useState } from "react";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { type Address, isAddressEqual } from "viem";
import { native } from "@market/protocol";
import { Button, GiantTabs, Hero, TokenMedia, Toolbar, ViewToggle, type View } from "@/components/ui";
import { CHAIN_ID } from "@/lib/env";
import { marketView } from "@/lib/marketView";
import { useMarket } from "./useMarket";
import { isV110, marketPath } from "@/lib/marketRelease";
import { History } from "./History";
import { type PositionFilter } from "./portfolio";
import { Transfers } from "./Transfers";
import { Claim, Credits } from "./Account";
import { Artwork } from "./Detail";
import { expiry } from "./Trade";
import { actionLabel, useBook, useToken, useCollections, amount, short, hrefFor, type Item } from "./data";
import s from "./Market.module.css";
import styles from "./Discovery.module.css";

type IndexQuery = ReturnType<typeof useBook> | ReturnType<typeof useCollections>;

function IndexError({ q }: { q: IndexQuery }) {
  if (!q.error || q.isFetchNextPageError) return null;
  return (
    <div className={s.notice} role="alert">
      {q.error.message} {q.data && "Showing the last successful update. "}
      <button className={s.minor} disabled={q.isFetching} onClick={() => q.refetch()}>
        Retry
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

export function Collections() {
  const q = useCollections();
  return (
    <>
      <Hero className={styles.hero}>
        <h1 className={s.title}>Collections</h1>
        <Link href="/sell" className={styles.create} aria-label="Sell an NFT">Sell</Link>
      </Hero>
      {q.isPending && <p className={s.notice}>Reading collections…</p>}
      <IndexError q={q} />
      {q.data?.pages[0]?.items.length === 0 && <p className={s.notice}>No collections yet.</p>}
      {q.data?.pages
        .flatMap((p) => p.items)
        .map((i) => (
          <Collection key={i.collection} address={i.collection} count={i.count} listed={i.listed} />
        ))}
      <Pager q={q} />
      {q.data?.pages[0]?.block && <p className={s.notice}>Indexed through block {q.data.pages[0].block}.</p>}
    </>
  );
}

function Position({ item: i, grid, owner, mine, section }: {
  item: Item; grid: boolean; owner?: Address; mine?: boolean; section: Section;
}) {
  const { data } = useToken(i.collection, i.tokenId);
  const offers = section === "offers";
  const image = i.collection && data?.image;
  const showArtwork = !image && section !== "listings";
  const ask = i.asks[0], bid = i.bids[0];
  const maker = (o: { maker: Address }) => owner && isAddressEqual(o.maker, owner);
  const listing = i.asks.find(maker), offer = i.bids.find(maker);
  const delivery = mine && i.collection && i.live && BigInt(i.balance) > 0n;
  const recover = mine && !!offer && !i.live;
  const label = i.collection ? data?.name || "NFT #" + i.tokenId : i.name || actionLabel(i.address);
  const useValue = BigInt(i.valuePerUnit);
  const unit = i.totalSupply === "1" ? "" : " each";
  const topOffer = bid && <>Top offer <strong>{amount(bid.price)}</strong>{unit}</>;
  const purchase = ask && (
    <>
      {useValue > 0n ? "Buy and use" : "Listing"}{i.asks.length > 1 && " from"}{" "}
      <strong>{amount(BigInt(ask.price) + useValue)}</strong>{unit}
    </>
  );
  return (
    <Link
      className={grid ? styles.card : styles.row}
      data-text-only={!image && section === "listings" ? true : undefined}
      href={hrefFor(i.id) + (delivery || recover ? "#trade" : "")}
    >
      <span className={s.item}>
        {image && <TokenMedia size={grid ? undefined : 48} src={image} alt="" />}
        {showArtwork && (
          <span className={s.thumb} style={grid ? undefined : { width: 48 }}>
            <Artwork id={BigInt(i.id)} />
          </span>
        )}
        <span>
          <strong><bdi>{label}</bdi></strong>
          {i.collection && i.name && <small>Action · <bdi>{i.name}</bdi></small>}
          {i.description && <small className={s.summary} dir="auto">{i.description}</small>}
          <small>
            {i.collection ? (
              <>NFT · {short(i.collection)}{data?.name && " #" + i.tokenId}{showArtwork && " · Action artwork"}</>
            ) : (
              <>
                Issuer {short(i.issuer)}{!i.consumable && " · Reusable"}
                {!owner && i.live && i.asks.length === 1 && ask && i.totalSupply !== "1" && " · " + ask.quantity + " listed"}
              </>
            )}
            {i.live && i.deadline !== "0" && " · Expires " + expiry(BigInt(i.deadline))}
          </small>
          {owner && (
            <small>
              {i.balance} held{listing && i.live ? " · Listing " + listing.quantity + " × " + amount(listing.price) : ""}
              {offer ? " · Offer " + offer.quantity + " × " + amount(offer.price) : ""}
            </small>
          )}
        </span>
      </span>
      <span className={styles.prices}>
        {i.live ? (
          <>
            {offers ? topOffer : purchase ?? topOffer ?? "Unlisted"}
            {offers && purchase && <small>{purchase}</small>}
            {useValue > 0n && (
              <small>
                {ask ? "Listing " + amount(ask.price) + " · Use " + amount(useValue) : amount(useValue) + " to use per unit"}
              </small>
            )}
            {!offers && ask && bid && <small>{topOffer}</small>}
            {delivery && <small className={s.minor}>Take delivery ↗</small>}
          </>
        ) : (
          <>
            {i.totalSupply === "0" ? "Spent" : "Expired"}
            {offer && <small className={recover ? s.minor : undefined}>
              {recover ? "Cancel offer to release " : "In offer "}{amount(BigInt(offer.quantity) * BigInt(offer.price))}
            </small>}
          </>
        )}
      </span>
    </Link>
  );
}

// Each section has its own cursor. A holdings filter must not reset receipt or activity pages.
function AccountHistory({ owner, me }: { owner: Address; me: boolean }) {
  const claims = useBook({ account: owner }, "receipts");
  const events = useBook({ account: owner }, "activity");
  const receipts = claims.data?.pages.flatMap(p => p.receipts) ?? [];
  return (
    <>
      {(receipts.length > 0 || claims.error || claims.hasNextPage) && <h2 className={s.section}>Receipts</h2>}
      {receipts.map((r) => (
        <div key={r.id} className={s.line}>
          <Link className={s.minor} href={hrefFor(r.id)} title={"Receipt #" + r.id}>
            <bdi>{r.name || (r.collection ? short(r.collection) + " #" + r.tokenId : "Receipt")}</bdi>
            {" · #…" + r.id.slice(-8)}
          </Link>
          <span>{r.balance === "1" ? "Held" : r.claimed ? "Claimed elsewhere" : "Unclaimed"}</span>
          {me && !r.claimed && isAddressEqual(r.holder, owner) && <Claim id={BigInt(r.id)} />}
        </div>
      ))}
      {claims.isPending && <p className={s.notice}>Reading receipts…</p>}
      <IndexError q={claims} />
      <Pager q={claims} label="Load more receipts" />
      {(events.data?.pages.some(p => p.activity.length) || events.error || events.hasNextPage) && (
        <>
          <h2 className={s.section}>Activity</h2>
          <IndexError q={events} />
          {events.data && <History pages={events.data.pages} owner={owner} />}
        </>
      )}
      {events.isPending && <p className={s.notice}>Reading activity…</p>}
      <Pager q={events} label="Load more activity" />
    </>
  );
}

type Section = "listings" | "offers" | "actions" | "activity" | "account" | "detail" | "collection";
export function Browse({
  section,
  owner,
  collection,
  id,
  tokenId,
  search,
}: {
  section: Section;
  owner?: Address;
  collection?: Address;
  id?: string;
  tokenId?: string;
  search?: string;
}) {
  const { address } = useAccount();
  const { d } = useMarket();
  const [position, setPosition] = useState<PositionFilter>();
  const [view, setView] = useState<View>("table");
  const [sort, setSort] = useState("newest");
  const [scope, setScope] = useState("all");
  const discover = section === "actions" || section === "collection";
  const [includePast, setIncludePast] = useState(!!search || tokenId !== undefined);
  const history = section === "activity" || section === "detail";
  const q = useBook({
    ...(section === "listings"
      ? { listed: "1", sort: sort === "newest" && isV110(d) ? "recent" : sort }
      : section === "offers"
        ? { offered: "1" }
        : discover && !includePast
          ? { live: "1" }
          : {}),
    ...(search ? { name: search } : {}),
    ...(scope !== "all" ? { type: scope } : {}),
    ...(owner && position ? { position } : {}),
    ...(id ? { id } : {}),
    ...(owner ? { account: owner } : {}),
    ...(collection ? { collection } : {}),
    ...(tokenId ? { tokenId } : {}),
  }, history ? "activity" : "items");
  const { data } = useToken(collection ?? null, tokenId ?? null);
  const pages = q.data?.pages;
  const items = pages?.flatMap((p) => p.items) ?? [];

  const emptyAccount = owner && pages && !items.length && !q.hasNextPage && !position && scope === "all";
  const me = owner && address && isAddressEqual(owner, address);
  const main = section === "listings" || section === "offers" || section === "actions";

  return (
    <>
      {main ? (
        <Hero className={styles.hero}>
          <GiantTabs
            className={s.tabs}
            tabs={[
              { label: "Listings", href: marketPath(d, "/"), active: section === "listings" },
              { label: "Offers", href: marketPath(d, "/offers"), active: section === "offers" },
              { label: "Actions", href: marketPath(d, "/actions"), active: section === "actions" },
            ]}
          />
          {section !== "offers" && (
            <Link className={styles.create} href={section === "actions" ? "/create" : "/sell"}
              aria-label={section === "actions" ? "Create Action" : "Sell an NFT"}>
              {section === "actions" ? "Create" : "Sell"}
            </Link>
          )}
        </Hero>
      ) : section !== "detail" && (
        <Hero>
          <h1 className={s.title}>
            {owner
              ? me
                ? "Yours"
                : short(owner)
              : collection
                ? data?.name || short(collection) + (tokenId ? " #" + tokenId : "")
                : "Activity"}
          </h1>
        </Hero>
      )}
      {search && (
        <p className={s.notice}>
          Action names matching “<bdi>{search}</bdi>” · <Link href="/actions">Clear search</Link>
        </p>
      )}
      {owner && (
        <>
          <p className={s.notice + " " + styles.address}>
            {owner}
            {d.chainId === 11155111 && isV110(d) && process.env.NEXT_PUBLIC_MARKET_DUAL === "1" && (
              <> · <Link href={"/1.0.0/a/" + owner}>Check separate balances on 1.0.0</Link></>
            )}
          </p>
          <Credits
            key={owner + ":" + address}
            owner={owner}
            portfolio={pages?.[0]?.portfolio}
            indexedBlock={pages?.[0]?.block}
            indexedCredit={pages?.[0]?.credit}
            stale={!!q.error}
            filter={position}
            onFilter={(next) => {
              setScope("all");
              setPosition(next === position ? undefined : next);
            }}
          />
          {me && <Transfers />}
          {!emptyAccount && <h2 className={s.section}>Holdings and open orders</h2>}
        </>
      )}
      {collection && (
        <div className={s.line}>
          <span>{collection}</span>
          <Link className={s.minor} href={"/sell?nft=" + collection + (tokenId ? "&id=" + tokenId : "")}>
            Sell an NFT
          </Link>
        </div>
      )}
      {!history && !emptyAccount && (
        <Toolbar className={styles.toolbar}
          left={
            <div className={s.controls}>
              {!collection && (
                <select aria-label="Asset type" value={scope} onChange={(e) => {
                  setPosition(undefined);
                  setScope(e.target.value);
                }}>
                  <option value="all">All types</option>
                  <option value="nft">NFTs</option>
                  <option value="other">Other Actions</option>
                </select>
              )}
              {owner && position && (
                <button type="button" className={s.minor} onClick={() => setPosition(undefined)}>
                  Clear filter ×
                </button>
              )}
              {discover && (
                <label className={s.includePast}>
                  <input type="checkbox" aria-label="Include past Actions" checked={includePast} onChange={e => setIncludePast(e.target.checked)} />
                  <span>Include past<span className={styles.extra}> Actions</span></span>
                </label>
              )}
              {section === "listings" && (
                <select aria-label="Sort listings" value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="newest">{isV110(d) ? "Newest listings" : "Newest Actions"}</option>
                  <option value="lowest">Listing price ↑</option>
                  <option value="highest">Listing price ↓</option>
                </select>
              )}
            </div>
          }
          right={<ViewToggle value={view} onChange={setView} />}
        />
      )}
      {q.isPending && (
        <p role="status" className={s.notice}>
          Loading…
        </p>
      )}
      <IndexError q={q} />
      {pages && (
        <>
          {!history && (
            <>
              <div className={view === "grid" ? s.grid : undefined}>
                {items.map((i) => (
                  <Position key={i.id} item={i} section={section} owner={owner} mine={!!me} grid={view === "grid"} />
                ))}
              </div>
              {!items.length && (
                <div className={s.empty}>
                  <p>
                    {scope !== "all" ? "No matches for this filter."
                      : section === "offers" ? "No open offers."
                      : section === "listings" ? "No open listings."
                      : discover && !includePast ? "No live Actions. Include past Actions to see earlier activity."
                      : owner && !position ? "No holdings or open orders." : "No matching Actions."}
                  </p>
                  {scope !== "all" ? (
                    <button className={s.minor} onClick={() => setScope("all")}>Clear filter</button>
                  ) : emptyAccount ? (
                    <Link href="/">Browse listings</Link>
                  ) : main && (
                    <div className={s.actions}>
                      {section === "offers" ? <Link href="/actions">Choose an Action to make an offer</Link>
                        : section === "listings" && CHAIN_ID === 11155111 ? <Link href="/prints">Make a test NFT</Link>
                        : <Link href="/activity">View market activity</Link>}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
          {history && <History pages={pages} id={id} />}
        </>
      )}
      <Pager q={q} label={owner ? "Load more holdings and orders" : "Load more"} />
      {owner && <AccountHistory owner={owner} me={!!me} />}
      {pages?.[0] && section !== "detail" && !emptyAccount && (
        <p className={s.notice}>Indexed through block {pages[0].block}.</p>
      )}
    </>
  );
}

export function Token({ collection, tokenId }: { collection: Address; tokenId: string }) {
  const { d, pub } = useMarket();
  const q = useQuery({
    queryKey: ["market-v1", "nft", d.chainId, d.market, collection, tokenId],
    queryFn: () => marketView(d, "nft/" + collection + "?token=" + tokenId,
      () => native.discoverNativeNFT(pub, d, collection, BigInt(tokenId))),
    retry: false,
    refetchInterval: 8000,
  });
  if (q.isPending) return <div className={s.notice}>Checking NFT custody…</div>;
  return (
    <>
      {q.error && (
        <p role="alert" className={s.notice}>
          {q.error.message}
        </p>
      )}
      {q.data?.id ? (
        <p className={s.notice}>
          <Link href={hrefFor(String(q.data.id))}>Open current delivery Action</Link>
        </p>
      ) : null}
      <Browse section="collection" collection={collection} tokenId={tokenId} />
    </>
  );
}
