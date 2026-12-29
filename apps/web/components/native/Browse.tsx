"use client";

import Link from "./MarketLink";
import { useState } from "react";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { type Address, isAddressEqual } from "viem";
import { native } from "@market/protocol";
import { Button, GiantTabs, Hero, TokenMedia, Toolbar, ViewToggle, type View } from "@/components/ui";
import { CHAIN_ID } from "@/lib/env";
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
        <strong>{data?.name || short(address)}</strong>
      </span>
      <span>
        {listed !== undefined && <>{listed} listed now · </>}
        {count} {count === 1 ? "Action" : "Actions"} total
      </span>
    </Link>
  );
}

export function Collections() {
  const { d } = useMarket();
  const q = useCollections();
  return (
    <>
      <Hero>
        <h1 className={s.title}>Collections</h1>
        <Button href={marketPath(d, "/sell")}>Sell an NFT</Button>
      </Hero>
      {q.isPending && <p className={s.notice}>Reading collections…</p>}
      <IndexError q={q} />
      {q.data?.pages[0]?.items.length === 0 && <p className={s.notice}>No NFT Actions indexed yet.</p>}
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

function Position({ item: i, grid, owner, mine }: { item: Item; grid: boolean; owner?: Address; mine?: boolean }) {
  const { data } = useToken(i.collection, i.tokenId);
  const ask = i.asks[0],
    bid = i.bids[0];
  const maker = (o: { maker: Address }) => owner && isAddressEqual(o.maker, owner);
  const listing = i.asks.find(maker),
    offer = i.bids.find(maker);
  const delivery = mine && i.collection && i.live && BigInt(i.balance) > 0n;
  const recover = mine && !!offer && !i.live;
  const label = i.collection ? data?.name || "NFT #" + i.tokenId : i.name || actionLabel(i.address);
  function statusNote() {
    if (!i.live && offer) return "Cancel offer to release " + amount(BigInt(offer.quantity) * BigInt(offer.price));
    if (!i.live) return i.totalSupply === "0" ? "No units left" : expiry(BigInt(i.deadline));
    const cost = i.valuePerUnit !== "0"
      ? ask
        ? amount(BigInt(ask.price) + BigInt(i.valuePerUnit)) + " to buy and use one unit"
        : amount(i.valuePerUnit) + " to use per unit"
      : i.collection ? "NFT delivery" : "No use fee";
    return i.deadline === "0" ? cost : cost + " · Expires " + expiry(BigInt(i.deadline));
  }
  const prices = (
    <>
      <span>
        {i.live && ask ? amount(ask.price) : "—"}
        <small>Lowest listing{!i.collection && " per unit"}</small>
      </span>
      <span>
        {i.live && bid ? amount(bid.price) : "—"}
        <small>Top offer{!i.collection && " per unit"}</small>
      </span>
    </>
  );
  return (
    <Link className={grid ? undefined : s.row} href={hrefFor(i.id) + (delivery || recover ? "#trade" : "")}>
      <span className={s.item}>
        {i.collection && data?.image ? (
          <TokenMedia size={grid ? undefined : 48} src={data?.image} alt="" />
        ) : (
          <span className={s.thumb} style={grid ? undefined : { width: 48 }}>
            <Artwork id={BigInt(i.id)} />
          </span>
        )}
        <span>
          <strong><bdi>{label}</bdi></strong>
          {i.name && (
            <>
              {i.collection && <small>Action · <bdi>{i.name}</bdi></small>}
              {i.description && <small className={s.summary} dir="auto">{i.description}</small>}
            </>
          )}
          <small>Issuer {short(i.issuer)} · Action {short(i.address)}</small>
          <small>
            {i.collection
              ? short(i.collection) + " · #" + i.tokenId + (!data?.image ? " · Action artwork" : "")
              : "Calls " + short(i.target)}
          </small>
          {!i.collection && (
            <small>
              {i.consumable ? "Consumable" : "Reusable"} · {i.maxUnits} max per call
            </small>
          )}
          {owner && (
            <small>
              {i.balance} held{listing ? " · Listing " + listing.quantity + " × " + amount(listing.price) : ""}
              {offer ? " · Offer " + offer.quantity + " × " + amount(offer.price) : ""}
            </small>
          )}
        </span>
      </span>
      {grid ? <span className={s.cardInfo}>{prices}</span> : prices}
      <span className={!i.live ? s.inactive : undefined}>
        {i.live ? i.totalSupply + " outstanding" : i.totalSupply === "0" ? "Spent" : "Expired"}
        <small className={recover ? s.minor : undefined}>{statusNote()}</small>
        {delivery && <small className={s.minor}>Take delivery ↗</small>}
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
      <h2 className={s.section}>Receipts</h2>
      {claims.data && !receipts.length && <p className={s.notice}>No receipts yet.</p>}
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
      <h2 className={s.section}>Activity</h2>
      {events.isPending && <p className={s.notice}>Reading activity…</p>}
      <IndexError q={events} />
      {events.data && <History pages={events.data.pages} owner={owner} />}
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

  const me = owner && address && isAddressEqual(owner, address);
  const main = section === "listings" || section === "offers" || section === "actions";

  return (
    <>
      {main ? (
        <Hero>
          <GiantTabs
            className={s.tabs}
            tabs={[
              { label: "Listings", href: marketPath(d, "/"), active: section === "listings" },
              { label: "Offers", href: marketPath(d, "/offers"), active: section === "offers" },
              { label: "Actions", href: marketPath(d, "/actions"), active: section === "actions" },
            ]}
          />
          {section !== "offers" && (
            <Button href={marketPath(d, section === "actions" ? "/create" : "/sell")}>
              {section === "actions" ? "Create Action" : "Sell an NFT"}
            </Button>
          )}
        </Hero>
      ) : section === "detail" ? (
        <h2 className={s.section}>Activity</h2>
      ) : (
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
          <p className={s.notice}>
            {owner}
            {isV110(d) && process.env.NEXT_PUBLIC_MARKET_DUAL === "1" && (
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
          <h2 className={s.section}>Holdings and open orders</h2>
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
      {!history && (
        <Toolbar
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
                  <input type="checkbox" checked={includePast} onChange={e => setIncludePast(e.target.checked)} />
                  Include past Actions
                </label>
              )}
              {section === "listings" && (
                <select aria-label="Sort listings" value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="newest">{isV110(d) ? "Newest listings" : "Newest Actions"}</option>
                  <option value="lowest">Price low to high</option>
                  <option value="highest">Price high to low</option>
                </select>
              )}
            </div>
          }
          right={<ViewToggle value={view} onChange={setView} />}
        />
      )}
      {q.isPending && (
        <p role="status" className={s.notice}>
          Reading the index…
        </p>
      )}
      <IndexError q={q} />
      {pages && (
        <>
          {!history && (
            <>
              <div className={view === "grid" ? s.grid : undefined}>
                {items.map((i) => (
                  <Position key={i.id} item={i} owner={owner} mine={!!me} grid={view === "grid"} />
                ))}
              </div>
              {!items.length && (
                <div className={s.empty}>
                  <p>
                    {scope !== "all" ? "No matches for this filter."
                      : section === "offers" ? "No open offers. Choose an Action to make an offer."
                      : section === "listings" ? "No open listings."
                      : discover && !includePast ? "No live Actions. Include past Actions to see earlier activity."
                      : owner && !position ? "No holdings or open orders." : "No matching Actions."}
                  </p>
                  {main && (
                    <div className={s.actions}>
                      <Link href="/activity">View market activity</Link>
                      {section === "offers" && <Link href="/actions">Browse Actions</Link>}
                      {section === "listings" && CHAIN_ID === 11155111 && <Link href="/prints">Make a test NFT</Link>}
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
      {pages?.[0] && (
        <p className={s.notice}>
          Indexed through block {pages[0].block}.{" "}
          {main && "Prices per unit. Open an Action to check current terms and availability."}
        </p>
      )}
    </>
  );
}

export function Token({ collection, tokenId }: { collection: Address; tokenId: string }) {
  const { d, pub } = useMarket();
  const q = useQuery({
    queryKey: ["market-v1", "nft", d.chainId, d.market, collection, tokenId],
    queryFn: () => native.discoverNativeNFT(pub, d, collection, BigInt(tokenId)),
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
