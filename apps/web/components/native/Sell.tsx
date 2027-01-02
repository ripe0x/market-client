"use client";

import { Suspense, useEffect, useState } from "react";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import Link from "./MarketLink";
import { useSearchParams } from "next/navigation";
import { useInfiniteQuery } from "@tanstack/react-query";
import { formatEther, getAddress, isAddress, type Address } from "viem";
import { native, shortAddress } from "@market/protocol";
import { Button, Hero, TokenMedia } from "@/components/ui";
import { marketPath } from "@/lib/marketRelease";
import { Create } from "./Create";
import { IndexError } from "./Browse";
import { ShareListing } from "./ShareListing";
import marketStyles from "./Market.module.css";
import { actionLabel, hrefFor, useBook, useCollections, useToken, type Item } from "./data";
import { isRelease } from "@/lib/marketRelease";
import { rememberIntent } from "./tradeIntent";
import { holdingCollections } from "@/lib/env";
import { rpcMessage } from "@/lib/rpcError";
import { useMarket } from "./useMarket";
import {
  amount,
  keyOf,
  listedAction,
  quoteListings,
  sameQuote,
  type ListingQuote,
  type Selection,
} from "./listing";
import form from "@/components/screens/CreateListingForm.module.css";
import styles from "./Sell.module.css";

type NFT = Selection & { name?: string | null; collectionName?: string | null; image?: string | null };
type Reviewed = ListingQuote & { minimum: string; custom: boolean; confirmed: boolean };

function parseSelection(collection: string, tokenId: string): Selection | undefined {
  if (isAddress(collection) && /^\d{1,78}$/.test(tokenId) && BigInt(tokenId) < 2n ** 256n) {
    return { collection: getAddress(collection), tokenId: BigInt(tokenId) };
  }
}

function useHoldings(account: Address, deployment: native.NativeDeployment) {
  const walletWide = deployment.chainId === 1 || deployment.chainId === 11155111;
  const known = useCollections(!walletWide);
  const query = new URLSearchParams({ owner: account });
  if (!walletWide) {
    const indexed = known.data?.pages.flatMap(p => p.items.map(i => ({ address: i.collection }))) ?? [];
    for (const address of holdingCollections(indexed).slice(0, 50)) query.append("collection", address);
  }
  return useInfiniteQuery({
    queryKey: ["sell-holdings", deployment.chainId, query.toString()],
    enabled: walletWide || !known.isLoading || query.has("collection"),
    staleTime: 15_000,
    retry: false,
    initialPageParam: null as { name: string; value: string } | null,
    queryFn: async ({ pageParam, signal }) => {
      const params = new URLSearchParams(query);
      if (pageParam) params.set(pageParam.name, pageParam.value);
      const response = await fetch("/api/nfts/owned?" + params, { signal });
      if (!response.ok) throw new Error("Wallet holdings unavailable.");
      const items = (await response.json()) as Array<
        Omit<NFT, "collection" | "tokenId"> & { nft: Address; tokenId: string }
      >;
      const pageKey = response.headers.get("X-Market-Page-Key");
      const before = response.headers.get("X-Market-Before");
      return {
        transfers: response.headers.get("X-Market-Discovery") === "transfers",
        items: items.map(item => ({ ...item, collection: getAddress(item.nft), tokenId: BigInt(item.tokenId) })),
        next: pageKey ? { name: "pageKey", value: pageKey } : before ? { name: "before", value: before } : null,
      };
    },
    getNextPageParam: (page) => page.next ?? undefined,
  });
}

export function Sell({ create = false }: { create?: boolean }) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Wallet create={create} />
    </Suspense>
  );
}

function Wallet({ create }: { create: boolean }) {
  const params = useSearchParams();
  const market = useMarket();
  const { d, account } = market;
  const tab = create ? "new" : params.get("tab");
  const { openConnectModal } = useConnectModal();
  if (tab === "new") return (
    <>
      <Hero className={styles.hero}>
        <h1 className={marketStyles.title}>New Action</h1>
        <Link className={marketStyles.minor} href="/sell">Sell something you own</Link>
      </Hero>
      <div className="gutter"><Create /></div>
    </>
  );
  const nfts = account && (
    <div key="nfts" className={marketStyles.sell}>
      <Listing
        key={[d.chainId, d.market, account, params].join(":")}
        market={market}
        account={account}
        collectionHint={params.get("nft") ?? ""}
        initial={parseSelection(params.get("nft") ?? "", params.get("id") ?? "")}
      />
    </div>
  );
  return (
    <>
      <Hero className={styles.hero}>
        <h1 className={marketStyles.title}>Sell</h1>
        <Link className={marketStyles.minor} href="/sell?tab=new">Create an Action</Link>
      </Hero>
      {!account ? (
        <div className={marketStyles.notice}><Button onClick={openConnectModal}>Connect wallet</Button></div>
      ) : nfts}
    </>
  );
}

function Listing({
  market: ctx,
  account,
  initial,
  collectionHint,
}: {
  market: ReturnType<typeof useMarket>;
  account: Address;
  initial?: NFT;
  collectionHint: string;
}) {
  const { pub, d, list, pending } = ctx;
  const holdings = useHoldings(account, d);
  // NFTs in Market and Actions aren't in the wallet. The index has them.
  const market = useBook({ account, live: "1", ...(isRelease(d) ? { position: "owned" } : {}) }, "items");
  const held = (market.data?.pages.flatMap(p => p.items) ?? []).filter(i => BigInt(i.balance) > 0n);
  const [selection, setSelection] = useState<NFT[]>(initial ? [initial] : []);
  const [collection, setCollection] = useState<string>(initial?.collection ?? (isAddress(collectionHint) ? getAddress(collectionHint) : ""));
  const [token, setToken] = useState("");
  const [price, setPrice] = useState("");
  const [rows, setRows] = useState<Reviewed[]>([]);
  const [listed, setListed] = useState<Record<string, bigint>>({});
  const [separate, setSeparate] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const busy = pending || !!status;
  const transfers = holdings.data?.pages[0]?.transfers;
  const wallet = new Map(selection.map(nft => [keyOf(nft), nft]));
  for (const nft of holdings.data?.pages.flatMap(page => page.items) ?? []) {
    const key = keyOf(nft);
    if (!wallet.get(key)?.image) wallet.set(key, nft);
  }
  const remaining = rows.filter((row) => !listed[keyOf(row)]);
  const valid = remaining.every((row) => {
    const minimum = amount(row.minimum);
    return minimum !== undefined && minimum <= row.net && (minimum > 0n || row.confirmed);
  });

  function resetReview() {
    setRows([]);
    setError("");
  }

  function select(nft: NFT, toggle: boolean) {
    resetReview();
    const key = keyOf(nft);
    const active = selection.some((n) => keyOf(n) === key);
    if (active && toggle) setSelection(selection.filter((n) => keyOf(n) !== key));
    else if (!active && !listed[key]) setSelection([...selection.filter((n) => !listed[keyOf(n)]), nft]);
  }

  const gross = price.trim() ? amount(price.trim()) : undefined;
  const chosen = selection.filter((n) => !listed[keyOf(n)]);
  const wanted = chosen.map(keyOf).join(",");
  const quoteReady = gross !== undefined && !!wanted && !busy;
  useEffect(() => {
    if (!quoteReady) return;
    let current = true;
    const timer = setTimeout(async () => {
      setQuoting(true);
      try {
        const fresh = await quoteListings(pub, d, account, chosen, gross);
        if (!current) return;
        setRows(old => fresh.map(row => {
          // Keep a minimum the seller typed, even if a new royalty means the listing can't meet it.
          const previous = old.find(r => keyOf(r) === keyOf(row));
          return previous?.custom ? { ...row, minimum: previous.minimum, custom: true, confirmed: false }
            : { ...row, minimum: formatEther(row.net), custom: false, confirmed: false };
        }));
      } catch (e) {
        if (current) setError(rpcMessage(e, "Couldn’t calculate what you receive."));
      } finally {
        if (current) setQuoting(false);
      }
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
      setQuoting(false);
    };
    // The selection and price identify a quote. A new array of the same NFTs doesn't need another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, gross, attempt, quoteReady, account, d, pub]);

  async function submit() {
    if (!remaining.length || !valid || busy) return;
    setStatus("Checking your listings…");
    setError("");
    const completed = { ...listed };
    async function reconcile() {
      for (const item of remaining) {
        if (completed[keyOf(item)]) continue;
        const result = await listedAction(pub, d, account, item);
        if (result) completed[result.key] = result.id;
      }
      setListed({ ...completed });
      return remaining.filter((item) => !completed[keyOf(item)]);
    }

    try {
      await list(
        async (only?: Selection) => {
          const todo = only ? remaining.filter((row) => keyOf(row) === keyOf(only)) : remaining;
          if (!todo.length) return [];
          const fresh = await quoteListings(pub, d, account, todo, todo[0]!.price);
          const index = rows.findIndex((row) => keyOf(row) === keyOf(todo[0]!));
          setStatus(only ? `Listing ${index + 1} of ${rows.length} · Confirm in your wallet` : "Confirm in your wallet");
          return Promise.all(
            todo.map(async (item, i) => {
              if (!sameQuote(item, fresh[i]!))
                throw new Error("The amount you receive changed. Check it and list again.");
              const { collection, tokenId, price, feeBps } = item;
              const plan = await native.planNativeOperation(pub, d, account, {
                kind: "listNFT",
                collection,
                tokenId,
                price,
                feeBps,
                minNet: amount(item.minimum)!,
              });
              return { collection, tokenId, plan };
            }),
          );
        },
        "List NFTs",
        separate,
      );
      if ((await reconcile()).length)
        throw new Error("Could not verify all listings. Check your account before trying again.");
    } catch (e) {
      const message = rpcMessage(e, "Couldn’t complete the listing.");
      setError(message);
      await reconcile().catch(() => setError(message + " Check your account before trying again."));
      setAttempt(n => n + 1);
    } finally {
      void holdings.refetch();
      setStatus("");
    }
  }

  function update(item: Reviewed, changes: Partial<Reviewed>) {
    setRows(rows.map((row) => (row === item ? { ...row, ...changes } : row)));
  }

  const asset = chosen.length === 1 ? wallet.get(keyOf(chosen[0]!)) : undefined;
  const heading = asset ? asset.name || "NFT #" + asset.tokenId : chosen.length + " NFTs";
  const showOrder = chosen.length > 0 || rows.length > 0;
  const proceeds = remaining.reduce((total, row) => total + row.net +
    (row.artist.toLowerCase() === account.toLowerCase() ? row.royalty : 0n), 0n);
  return (
    <div className={showOrder ? form.layout : styles.picker}>
      <section className={showOrder ? form.left + " " + styles.afterSelection : undefined}>
        <div className={form.walletHead}>
          <h2 className={styles.heading}>Your NFTs</h2>
          {!!chosen.length && <span className={form.muted}>{chosen.length} selected</span>}
        </div>
        {/* Without the index, NFTs and Actions already in Market would vanish from the picker. */}
        <IndexError q={market} />
        {holdings.isError && !holdings.isFetchNextPageError && (
          <p className={styles.hint}>Couldn’t load your NFTs. Enter one below.</p>
        )}
        {holdings.isLoading && <p className={styles.hint}>Loading…</p>}
        {!wallet.size && holdings.isSuccess && !holdings.hasNextPage && (
          <p className={styles.hint}>No NFTs found{transfers ? " in recent transfers" : ""}. Enter one below.</p>
        )}
        {transfers && !!wallet.size && (
          <p className={styles.hint}>Showing recent transfers only. Enter other NFTs below.</p>
        )}
        <div className={form.nftGrid + " " + styles.wallet} role="group" aria-label="Wallet NFTs">
          {[...wallet].map(([key, nft]) => {
            const selected = chosen.some((n) => keyOf(n) === key);
            return (
              <button
                key={key}
                className={form.nftCard}
                disabled={busy || !!listed[key]}
                aria-pressed={selected}
                onClick={() => select(nft, true)}
              >
                <span className={form.nftMedia} data-selected={selected}>
                  <TokenMedia nft={nft.collection} tokenId={nft.tokenId.toString()} src={nft.image} />
                </span>
                <span className={form.nftMeta}>
                  <span>
                    {nft.collectionName || shortAddress(nft.collection)}{" "}
                    <span className={form.nftId}>#{nft.tokenId.toString()}</span>
                  </span>
                  {listed[key] && "Listed"}
                </span>
              </button>
            );
          })}
          {held.map(item => (wallet.has(item.collection + ":" + item.tokenId) ? null :
            <Held key={item.id} item={item} account={account} />))}
        </div>
        {holdings.isFetchNextPageError && <p role="alert" className={styles.hint}>Couldn’t load more NFTs. Try again.</p>}
        {holdings.hasNextPage && (
          <div className={styles.hint}>
            <Button variant="secondary" disabled={busy || holdings.isFetching} onClick={() => holdings.fetchNextPage()}>
              {holdings.isFetchingNextPage ? "Searching…" : transfers ? "Search older transfers" : "Load more NFTs"}
            </Button>
          </div>
        )}
        <details className={styles.manualOptions} open={!!collectionHint && !initial}>
          <summary>Enter NFT manually</summary>
          <form
            className={styles.manual}
            onSubmit={(event) => {
              event.preventDefault();
              if (busy) return;
              const nft = parseSelection(collection.trim(), token.trim());
              if (!nft) return setError("Enter a collection address and numeric NFT ID.");
              if (listed[keyOf(nft)]) return setError("This NFT was already listed.");
              select(nft, false);
              setToken("");
            }}
          >
            <label>
              Contract address
              <input
                disabled={busy}
                placeholder="0x…"
                value={collection}
                onChange={(e) => setCollection(e.target.value)}
              />
            </label>
            <label>
              NFT ID
              <input
                disabled={busy}
                inputMode="numeric"
                placeholder="2"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            </label>
            <Button variant="secondary" type="submit" disabled={busy}>
              Add NFT
            </Button>
          </form>
        </details>
        {!showOrder && error && <p role="alert" className={styles.hint}>{error}</p>}
      </section>
      {showOrder && (
          <section className={form.panel}>
            <div className={styles.selected}>
              {asset && (
                <TokenMedia nft={asset.collection} tokenId={String(asset.tokenId)} src={asset.image} size={64} />
              )}
              <div>
                <h2 className={form.title}>
                  {!chosen.length && remaining.length === 0 && rows.length ? "Listed" : <bdi>{heading}</bdi>}
                </h2>
                {asset && (
                  <span title={asset.collection} className={styles.address}>
                    {shortAddress(asset.collection, 8, 6)}{asset.name && " · #" + asset.tokenId}
                  </span>
                )}
              </div>
            </div>
            {!!chosen.length && (
              <>
                <label className={styles.field}>
                  Price in ETH{chosen.length > 1 && " per NFT"}
                  <input
                    aria-label="Price in ETH"
                    aria-invalid={!!price.trim() && gross === undefined}
                    disabled={busy}
                    inputMode="decimal"
                    value={price}
                    placeholder="0.00"
                    onChange={(event) => {
                      setPrice(event.target.value);
                      resetReview();
                    }}
                  />
                </label>
              </>
            )}
            {!!price.trim() && gross === undefined && <p className={styles.message}>Enter ETH with up to 18 decimal places.</p>}
            {remaining.map((row) => {
              const min = amount(row.minimum);
              const own = row.artist.toLowerCase() === account.toLowerCase() ? row.royalty : 0n;
              const problem = min === undefined || min > row.net;
              return (
                <div key={keyOf(row)} className={styles.quote}>
                  {rows.length > 1 && <strong>{wallet.get(keyOf(row))?.name || "#" + row.tokenId}</strong>}
                  <div className={form.srow}>
                    <strong>You receive</strong>
                    <strong>{formatEther(row.net + own)} ETH</strong>
                  </div>
                  {own > 0n && <span className={styles.address}>Including {formatEther(own)} ETH royalty</span>}
                  {row.fee > 0n && (
                    <div className={form.srow}>
                      <span>Market fee</span>
                      <span>{formatEther(row.fee)} ETH</span>
                    </div>
                  )}
                  {row.royalty > own && (
                    <div className={form.srow}>
                      <span>Royalty</span>
                      <span>{formatEther(row.royalty)} ETH</span>
                    </div>
                  )}
                  <details className={styles.recipients} open={row.custom && (problem || min !== row.net)}>
                    <summary>Set a custom minimum</summary>
                    <label className={styles.field}>
                      Minimum you receive{own > 0n && ", before royalty"} (ETH)
                      <input
                        disabled={busy}
                        aria-label={`Minimum you receive for #${row.tokenId} in ETH`}
                        inputMode="decimal"
                        value={row.minimum}
                        onChange={(event) => update(row, { minimum: event.target.value, custom: true, confirmed: false })}
                      />
                    </label>
                  </details>
                  {problem ? (
                    <p role="alert">Enter a minimum between 0 and {formatEther(row.net)} ETH.</p>
                  ) : min === 0n ? (
                    <label className={styles.check}>
                      <input
                        type="checkbox"
                        checked={row.confirmed}
                        disabled={busy}
                        onChange={(event) => update(row, { confirmed: event.target.checked })}
                      />{" "}
                      I accept receiving zero for this NFT.
                    </label>
                  ) : (
                    min < row.net && <p>You may receive as little as {formatEther(min)} ETH.</p>
                  )}
                </div>
              );
            })}
            {remaining.length > 1 && (
              <div className={styles.quote}>
                <div className={form.srow}><strong>You receive if all sell</strong><strong>{formatEther(proceeds)} ETH</strong></div>
              </div>
            )}
            {Object.entries(listed).map(([key, id]) => (
              <div key={key} className={styles.quote}>
                <strong>Listed #{key.split(":")[1]} · {shortAddress(getAddress(key.split(":")[0]!))}</strong>
                <ShareListing id={id} />
                <Link className={styles.link} href={"/action/" + id}>
                  View listing
                </Link>
              </div>
            ))}
            <div role="status" className={styles.message}>
              {status}
            </div>
            {error && (
              <div role="alert" className={styles.message}>
                {error}
              </div>
            )}
            {!!remaining.length && (
              <>
                <p className={form.copy}>
                  {remaining.length === 1 ? "The NFT moves into Market until it sells or you take it back."
                    : "Each NFT moves into Market until it sells or you take it back."}
                </p>
                <p className={form.copy}>
                  Up to {remaining.length * 2} wallet confirmations for approvals and listings.
                  If you stop, confirmed approvals and listings stay active.
                </p>
                <details className={styles.options}>
                  <summary>Approval and wallet options</summary>
                  <span className={styles.address}>Contract you approve · {d.nftListings?.address}</span>
                  {remaining.map(row => <div key={keyOf(row)}>
                    {row.fee > 0n && <p>Market fee goes to {row.income}</p>}
                    {row.royalty > 0n && <p>Royalty for #{String(row.tokenId)} goes to {row.artist}</p>}
                  </div>)}
                  <label className={styles.check}>
                    <input
                      disabled={busy}
                      type="checkbox"
                      checked={separate}
                      onChange={(e) => setSeparate(e.target.checked)}
                    />{" "}
                    Use separate transactions
                  </label>
                  <p>Choose this if your wallet rejects grouped requests.</p>
                </details>
              </>
            )}
            {!!chosen.length && (!remaining.length && error && !quoting && gross !== undefined ? (
              <Button block size="medium" onClick={() => { setError(""); setAttempt(attempt + 1); }}>Try again</Button>
            ) : (
              <Button block size="medium" disabled={busy || quoting || !remaining.length || !valid} onClick={submit}>
                {quoting ? "Checking…" : chosen.length === 1 ? "List NFT" : `List ${chosen.length} NFTs`}
              </Button>
            ))}
          </section>
      )}
    </div>
  );
}

/** Something already in Market: an NFT shown as itself, or an Action. Selling it happens on its page. */
function Held({ item, account }: { item: Item; account: Address }) {
  const token = useToken(item.collection, item.tokenId);
  const collection = useToken(item.collection, null).data;
  const listing = item.asks.find(o => o.maker.toLowerCase() === account.toLowerCase());
  const intent = listing ? "edit" : "list";
  const href = hrefFor(item.id) + "?from=" + encodeURIComponent("/sell");
  return (
    <div className={form.nftCard}>
      <Link href={href}>
        <span className={form.nftMedia}>
          {item.collection ? <TokenMedia nft={item.collection} tokenId={item.tokenId!} src={token.data?.image ?? null} />
            : <span className={styles.actionCard}><bdi>{item.name || actionLabel(item.address)}</bdi></span>}
        </span>
      </Link>
      <span className={form.nftMeta}>
        <span>
          {item.collection ? <>{collection?.name || shortAddress(item.collection)}{" "}
            <span className={form.nftId}>#{item.tokenId}</span></> : <bdi>{item.name || actionLabel(item.address)}</bdi>}
        </span>
        <Link className={styles.link} href={href + "&intent=" + intent} onClick={() => rememberIntent(item.id, intent)}>
          {listing ? "Edit price" : "List for sale"}
        </Link>
      </span>
    </div>
  );
}
