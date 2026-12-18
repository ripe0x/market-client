"use client";

import Link from "next/link";
import { useState } from "react";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { type Address, isAddressEqual, zeroAddress } from "viem";
import { native } from "@market/protocol";
import { Button, GiantTabs, Hero, TokenMedia, Toolbar, ViewToggle, type View } from "@/components/ui";
import { CHAIN_ID } from "@/lib/env";
import { useMarket } from "./useMarket";
import { Transfers } from "./Transfers";
import { Claim, Credits } from "./Account";
import { Artwork } from "./Detail";
import { useBook, useToken, useCollections, amount, short, hrefFor, when, type Item } from "./data";
import s from "./Market.module.css";

function Pager({ q }: { q: ReturnType<typeof useBook> | ReturnType<typeof useCollections> }) {
  return (
    <>
      {q.error && (
        <div className={s.notice} role="alert">
          {q.error.message}{" "}
          <button className={s.minor} onClick={() => q.refetch()}>
            Retry
          </button>
        </div>
      )}
      {q.hasNextPage && (
        <div className={s.more}>
          <Button disabled={q.isFetching} variant="secondary" onClick={() => q.fetchNextPage()}>
            Load more
          </Button>
        </div>
      )}
    </>
  );
}

function Collection({ address, count }: { address: Address; count: number }) {
  const { data } = useToken(address, null);
  return (
    <Link href={"/c/" + address} className={s.line}>
      <span className={s.item}>
        <TokenMedia nft={address} size={48} />
        <strong>{data?.name || short(address)}</strong>
      </span>
      <span>
        {count} {count === 1 ? "Action" : "Actions"}
      </span>
    </Link>
  );
}

export function Collections() {
  const q = useCollections();
  return (
    <>
      <Hero>
        <h1 className={s.title}>Collections</h1>
        <Button href="/sell">Sell an NFT</Button>
      </Hero>
      {q.isPending && <p className={s.notice}>Reading collections…</p>}
      {q.data?.pages[0]?.items.length === 0 && <p className={s.notice}>No NFT Actions indexed yet.</p>}
      {q.data?.pages
        .flatMap((p) => p.items)
        .map((i) => (
          <Collection key={i.collection} address={i.collection} count={i.count} />
        ))}
      <Pager q={q} />
    </>
  );
}

function Position({ item: i, grid, owner }: { item: Item; grid: boolean; owner?: Address }) {
  const { data } = useToken(i.collection, i.tokenId);
  const ask = i.asks[0],
    bid = i.bids[0];
  const maker = (o: { maker: Address }) => owner && isAddressEqual(o.maker, owner);
  const listing = i.asks.find(maker),
    offer = i.bids.find(maker);
  const label = i.collection ? data?.name || "NFT #" + i.tokenId : "Action " + short(i.address);
  const prices = (
    <>
      <span>
        {i.live && ask ? amount(ask.price) : "—"}
        <small>Lowest ask</small>
      </span>
      <span>
        {i.live && bid ? amount(bid.price) : "—"}
        <small>Top offer</small>
      </span>
    </>
  );
  return (
    <Link className={grid ? undefined : s.row} href={hrefFor(i.id)}>
      <span className={s.item}>
        {i.collection && data?.image ? (
          <TokenMedia size={grid ? undefined : 48} src={data?.image} alt="" />
        ) : (
          <span className={s.thumb} style={grid ? undefined : { width: 48 }}>
            <Artwork id={BigInt(i.id)} />
          </span>
        )}
        <span>
          <strong>{label}</strong>
          <small>
            {i.collection
              ? short(i.collection) + " · #" + i.tokenId + (!data?.image ? " · Action artwork" : "")
              : short(i.target) + " · " + i.selector}
          </small>
          {owner && (
            <small>
              {i.balance} held{listing ? " · Listed " + listing.quantity + " × " + amount(listing.price) : ""}
              {offer ? " · Bid " + offer.quantity + " × " + amount(offer.price) : ""}
            </small>
          )}
        </span>
      </span>
      {grid ? <span className={s.cardInfo}>{prices}</span> : prices}
      <span className={!i.live ? s.signal : undefined}>
        {i.live ? i.totalSupply + " outstanding" : i.totalSupply === "0" ? "Spent" : "Expired"}
        <small>
          {!i.live && offer
            ? "Cancel offer to release credit"
            : i.valuePerUnit !== "0"
              ? amount(i.valuePerUnit) + " to use per unit"
              : i.deadline !== "0"
                ? when(i.deadline)
                : i.consumable
                  ? "Consumable"
                  : "Reusable"}
        </small>
      </span>
    </Link>
  );
}

function History({ pages }: { pages: NonNullable<ReturnType<typeof useBook>["data"]>["pages"] }) {
  const rows = pages.flatMap((p) => p.activity);
  return (
    <>
      {!rows.length && <p className={s.notice}>No activity yet.</p>}
      {rows.map((r, i) => (
        <div className={s.history} key={r.tx + ":" + i}>
          <span>
            {r.id !== "0" ? <Link href={hrefFor(r.id)}>{r.kind}</Link> : <b>{r.kind}</b>}
            <small>{when(r.timestamp)}</small>
          </span>
          <span>
            {r.from !== zeroAddress && <Link href={"/a/" + r.from}>{short(r.from)}</Link>}
            {r.to !== zeroAddress && (
              <>
                {" "}
                → <Link href={"/a/" + r.to}>{short(r.to)}</Link>
              </>
            )}
          </span>
          <span>
            {r.amount !== "0" && (
              <>
                {r.kind === "BidSet"
                  ? "Bid escrow"
                  : r.kind === "AskSet"
                    ? "Asking total"
                    : r.kind === "Traded"
                      ? "Gross sale"
                      : r.kind === "BidCanceled"
                        ? "Released"
                        : r.kind === "Credited"
                          ? "Credit"
                          : "Withdrawal"}{" "}
                · {amount(r.amount)}
              </>
            )}
            {r.quantity !== "0" && <small>Quantity {r.quantity}</small>}
          </span>
          {CHAIN_ID === 1 || CHAIN_ID === 11155111 ? (
            <a href={"https://evm.now/tx/" + r.tx + "?chainId=" + CHAIN_ID}>{short(r.tx)}</a>
          ) : (
            <span title={r.tx}>{short(r.tx)}</span>
          )}
        </div>
      ))}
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
}: {
  section: Section;
  owner?: Address;
  collection?: Address;
  id?: string;
  tokenId?: string;
}) {
  const { address } = useAccount();
  const [view, setView] = useState<View>("table");
  const [sort, setSort] = useState("newest");
  const [scope, setScope] = useState("all");
  const q = useBook({
    ...(section === "listings"
      ? { listed: "1", sort }
      : section === "offers"
        ? { offered: "1" }
        : section === "actions"
          ? { live: "1" }
          : {}),
    ...(scope !== "all" ? { type: scope } : {}),
    ...(id ? { id } : {}),
    ...(owner ? { account: owner } : {}),
    ...(collection ? { collection } : {}),
    ...(tokenId ? { tokenId } : {}),
  });
  const { data } = useToken(collection ?? null, tokenId ?? null);
  const pages = q.data?.pages;
  const items = pages?.flatMap((p) => p.items) ?? [];
  const receipts = pages?.flatMap((p) => p.receipts) ?? [];
  const me = owner && address && isAddressEqual(owner, address);
  const history = section === "activity" || section === "detail";
  const main = section === "listings" || section === "offers" || section === "actions";

  return (
    <>
      {main ? (
        <Hero>
          <GiantTabs
            className={s.tabs}
            tabs={[
              { label: "Listings", href: "/", active: section === "listings" },
              { label: "Offers", href: "/offers", active: section === "offers" },
              { label: "Actions", href: "/actions", active: section === "actions" },
            ]}
          />
          <Button href={section === "actions" ? "/create" : "/sell"}>
            {section === "actions" ? "Create Action" : "Sell an NFT"}
          </Button>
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
      {owner && (
        <>
          <p className={s.notice}>{owner}</p>
          <Credits owner={owner} />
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
                <select aria-label="Asset type" value={scope} onChange={(e) => setScope(e.target.value)}>
                  <option value="all">All types</option>
                  <option value="nft">NFTs</option>
                  <option value="other">Other Actions</option>
                </select>
              )}
              {section === "listings" && (
                <select aria-label="Sort listings" value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="newest">Newest Actions</option>
                  <option value="lowest">Lowest ask</option>
                  <option value="highest">Highest ask</option>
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
      {pages && (
        <>
          {!history && (
            <>
              <div className={view === "grid" ? s.grid : undefined}>
                {items.map((i) => (
                  <Position key={i.id} item={i} owner={owner} grid={view === "grid"} />
                ))}
              </div>
              {!items.length && (
                <p className={s.notice}>
                  {section === "offers"
                    ? "No open offers. Select an Action to make an offer."
                    : section === "listings" && CHAIN_ID === 11155111
                      ? <>No matching listings. <Link href="/sell">List an NFT</Link> or <Link href="/prints">make a test NFT</Link>.</>
                      : "No matching Actions."}
                </p>
              )}
            </>
          )}
          {owner && (
            <>
              <h2 className={s.section}>Receipts</h2>
              {!receipts.length && <p className={s.notice}>No receipts yet.</p>}
              {receipts.map((r) => (
                <div key={r.id} className={s.line}>
                  <Link className={s.minor} href={hrefFor(r.id)}>
                    Receipt #{r.id}
                  </Link>
                  <span>{r.balance === "1" ? "Held" : r.claimed ? "Claimed" : "Unclaimed"}</span>
                  {me && !r.claimed && isAddressEqual(r.holder, owner) && <Claim id={BigInt(r.id)} />}
                </div>
              ))}
              <h2 className={s.section}>Activity</h2>
            </>
          )}
          {(history || owner) && <History pages={pages} />}
        </>
      )}
      <Pager q={q} />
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
