"use client";

import { Suspense, useState } from "react";
import Link from "./MarketLink";
import { useSearchParams } from "next/navigation";
import { useInfiniteQuery } from "@tanstack/react-query";
import { formatEther, getAddress, isAddress, type Address } from "viem";
import { native, shortAddress } from "@market/protocol";
import { OrderFrame } from "@/components/order";
import { ConnectWallet } from "@/components/screens/ConnectWallet";
import { Button, TokenMedia } from "@/components/ui";
import { useCollections } from "./data";
import { holdingCollections } from "@/lib/env";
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
type Reviewed = ListingQuote & { minimum: string; confirmed: boolean };

function parseSelection(collection: string, tokenId: string): Selection | undefined {
  if (isAddress(collection) && /^\d{1,78}$/.test(tokenId) && BigInt(tokenId) < 2n ** 256n) {
    return { collection: getAddress(collection), tokenId: BigInt(tokenId) };
  }
}

function useHoldings(account: Address, deployment: native.NativeDeployment) {
  const sepolia = deployment.chainId === 11155111;
  const known = useCollections(!sepolia);
  const query = new URLSearchParams({ owner: account });
  if (!sepolia) {
    const indexed = known.data?.pages.flatMap(p => p.items.map(i => ({ address: i.collection }))) ?? [];
    for (const address of holdingCollections(indexed).slice(0, 50)) query.append("collection", address);
  }
  return useInfiniteQuery({
    queryKey: ["sell-holdings", deployment.chainId, query.toString()],
    enabled: sepolia || !known.isLoading || query.has("collection"),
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

export function Sell() {
  return (
    <Suspense fallback={<p>Loading your wallet…</p>}>
      <Wallet />
    </Suspense>
  );
}

function Wallet() {
  const params = useSearchParams();
  const market = useMarket();
  if (!market.account) return <ConnectWallet to="list an NFT" />;
  return (
    <Listing
      key={[market.d.chainId, market.d.market, market.account, params].join(":")}
      market={market}
      account={market.account}
      collectionHint={params.get("nft") ?? ""}
      initial={parseSelection(params.get("nft") ?? "", params.get("id") ?? "")}
    />
  );
}

function Listing({
  market,
  account,
  initial,
  collectionHint,
}: {
  market: ReturnType<typeof useMarket>;
  account: Address;
  initial?: NFT;
  collectionHint: string;
}) {
  const { pub, d, list, pending } = market;
  const holdings = useHoldings(account, d);
  const [selection, setSelection] = useState<NFT[]>(initial ? [initial] : []);
  const [collection, setCollection] = useState<string>(initial?.collection ?? (isAddress(collectionHint) ? getAddress(collectionHint) : ""));
  const [token, setToken] = useState("");
  const [price, setPrice] = useState("");
  const [rows, setRows] = useState<Reviewed[]>([]);
  const [listed, setListed] = useState<Record<string, bigint>>({});
  const [separate, setSeparate] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const busy = pending || !!status;
  const transfers = holdings.data?.pages[0]?.transfers;
  const discovered = new Set<string>();
  const wallet = new Map(selection.map(nft => [keyOf(nft), nft]));
  for (const nft of holdings.data?.pages.flatMap(page => page.items) ?? []) {
    const key = keyOf(nft);
    discovered.add(key);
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

  async function review() {
    setStatus("Checking ownership and proceeds…");
    setError("");
    try {
      const gross = amount(price);
      if (gross === undefined) throw new Error("Enter an ETH amount with at most 18 decimal places.");
      const fresh = await quoteListings(
        pub,
        d,
        account,
        selection.filter((n) => !listed[keyOf(n)]),
        gross,
      );
      setRows(
        fresh.map((row) => {
          // Keep the prior floor visible on refresh even if the new royalty makes it unfillable.
          const previous = rows.find((old) => keyOf(old) === keyOf(row));
          return { ...row, minimum: previous?.minimum ?? formatEther(row.net), confirmed: false };
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not verify proceeds.");
    } finally {
      setStatus("");
    }
  }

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
          setStatus(only ? `Listing ${index + 1} of ${rows.length} · Confirm in wallet` : "Confirm in wallet…");
          return Promise.all(
            todo.map(async (item, i) => {
              if (!sameQuote(item, fresh[i]!))
                throw new Error("The deductions changed. Review the new amounts before listing.");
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
        throw new Error("Could not verify all listings. Check Yours before retrying.");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not complete listing.";
      setError(message);
      await reconcile().catch(() => setError(message + " Check Yours before retrying."));
    } finally {
      void holdings.refetch();
      setStatus("");
    }
  }

  function update(item: Reviewed, changes: Partial<Reviewed>) {
    setRows(rows.map((row) => (row === item ? { ...row, ...changes } : row)));
  }

  const chosen = selection.filter((n) => !listed[keyOf(n)]);
  const asset = chosen.length === 1 ? wallet.get(keyOf(chosen[0]!)) : undefined;
  const heading =
    asset
      ? asset.name || "NFT #" + asset.tokenId
      : chosen.length
        ? chosen.length + " NFTs"
        : "Select an NFT";
  return (
    <div className={form.layout}>
      <section className={form.left + (chosen.length || rows.length ? " " + styles.afterSelection : "")}>
        <div className={form.walletHead}>
          <strong>Choose NFTs</strong>
          <span className={form.muted}>{chosen.length} selected</span>
        </div>
        {holdings.isError && !holdings.isFetchNextPageError && (
          <p className={styles.hint}>Couldn’t load holdings. Enter the contract and NFT ID below.</p>
        )}
        {holdings.isLoading && <p className={styles.hint}>Loading holdings…</p>}
        {transfers && (
          <p className={styles.hint}>
            Showing NFTs from recent transfers. Add missing NFTs by address below.
          </p>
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
                  {listed[key] ? "Listed" : !discovered.has(key) && !rows.some(r => keyOf(r) === key) && "Check ownership at review"}
                </span>
              </button>
            );
          })}
        </div>
        {holdings.isFetchNextPageError && <p role="alert" className={styles.hint}>Couldn’t load more NFTs. Try again.</p>}
        {holdings.hasNextPage && (
          <div className={styles.hint}>
            <Button variant="secondary" disabled={busy || holdings.isFetching} onClick={() => holdings.fetchNextPage()}>
              {holdings.isFetchingNextPage ? "Searching…" : transfers ? "Search older transfers" : "Load more NFTs"}
            </Button>
          </div>
        )}
        <details className={styles.manualOptions} open={!initial}>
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
      </section>
      <OrderFrame noun="Listing" draft>
        <section className={form.panel}>
          <div className={styles.selected}>
            {asset && (
              <TokenMedia nft={asset.collection} tokenId={String(asset.tokenId)} src={asset.image} size={64} />
            )}
            <div>
              <h1 className={form.title}>
                {!chosen.length && remaining.length === 0 && rows.length ? "Listed" : <bdi>{heading}</bdi>}
              </h1>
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
              <p className={form.copy}>
                The listing helper moves the NFT into an Action. You hold the unit until it sells.
                Canceling removes the price. To get the NFT back, open the Action in <Link className={styles.link} href="/yours">Yours</Link> and choose Take delivery.
              </p>
            </>
          )}
          {remaining.map((row) => {
            const min = amount(row.minimum);
            return (
              <div key={keyOf(row)} className={styles.quote}>
                <strong>
                  #{row.tokenId.toString()} · {formatEther(row.price)} ETH
                </strong>
                <span className={styles.address}>{row.collection}</span>
                <div className={form.srow}>
                  <span>Native NFT fee</span>
                  <span>{formatEther(row.fee)} ETH</span>
                </div>
                {row.fee > 0n && <span className={styles.address}>{row.income}</span>}
                <div className={form.srow}>
                  <span>Royalty</span>
                  <span>{formatEther(row.royalty)} ETH</span>
                </div>
                {row.royalty > 0n && <span className={styles.address}>{row.artist}</span>}
                <div className={form.srow}>
                  <strong>Seller proceeds</strong>
                  <strong>{formatEther(row.net)} ETH</strong>
                </div>
                {row.royalty > 0n && row.artist.toLowerCase() === account.toLowerCase() && (
                  <div className={form.srow}>
                    <span>Your credit including royalty</span>
                    <span>{formatEther(row.net + row.royalty)} ETH</span>
                  </div>
                )}
                <label className={styles.field}>
                  Minimum proceeds in ETH
                  <input
                    disabled={busy}
                    aria-label={`Minimum proceeds for #${row.tokenId} in ETH`}
                    inputMode="decimal"
                    value={row.minimum}
                    onChange={(event) => update(row, { minimum: event.target.value, confirmed: false })}
                  />
                </label>
                {min === undefined || min > row.net ? (
                  <p>Enter a minimum between 0 and {formatEther(row.net)} ETH.</p>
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
          {Object.entries(listed).map(([key, id]) => (
            <div key={key} className={styles.quote}>
              <strong>Listed #{key.split(":")[1]} · {shortAddress(getAddress(key.split(":")[0]!))}</strong>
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
                Your wallet may ask for up to {remaining.length * 2} confirmations. Each NFT needs a listing and may need an approval.
                If you stop midway, completed listings and approvals stay active.
              </p>
              <details className={styles.options}>
                <summary>Approval and wallet options</summary>
                <span className={styles.address}>Listing helper · {d.nftListings?.address}</span>
              <label className={styles.check}>
                <input
                  disabled={busy}
                  type="checkbox"
                  checked={separate}
                  onChange={(e) => setSeparate(e.target.checked)}
                />{" "}
                Use separate transactions
              </label>
              <p>Use this if your wallet rejects grouped requests. Wallets without batching already send each transaction separately.</p>
              </details>
              <Button block size="medium" disabled={busy || !valid} onClick={submit}>
                {remaining.length === 1 ? "List NFT" : `List ${remaining.length} NFTs`}
              </Button>
            </>
          )}
          {!!chosen.length && (
            <Button
              block
              size="medium"
              variant={remaining.length ? "text" : "primary"}
              disabled={busy || !price}
              onClick={review}
            >
              {remaining.length ? "Refresh proceeds" : "Review listing"}
            </Button>
          )}
        </section>
      </OrderFrame>
    </div>
  );
}
