"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { getAddress, isAddress, isAddressEqual, zeroAddress, type Address } from "viem";
import type { native } from "@market/protocol";
import { Button, Hero } from "@/components/ui";
import { marketPath } from "@/lib/marketRelease";
import Link from "./MarketLink";
import { useMarket } from "./useMarket";
import { actionLabel, hrefFor, read, receiptStart, short, tokenOptions, type V1 } from "./data";
import s from "./Market.module.css";

async function index(d: native.NativeDeployment, params: string, signal: AbortSignal) {
  const page = await read<V1>(d, "?" + params, signal);
  if (page.chainId !== d.chainId || !isAddressEqual(page.market, d.market))
    throw new Error("Wrong Market index.");
  return page;
}

type Match = { href: string; title: string; detail: string };
function Results({ heading, items }: { heading: string; items: Match[] }) {
  if (!items.length) return null;
  return <>
    <h2 className={s.section}>{heading}</h2>
    {items.map(({ href, title, detail }) => (
      <Link className={s.line} key={href} href={href}>
        <strong><bdi>{title}</bdi></strong>
        <span>{detail}</span>
      </Link>
    ))}
  </>;
}

function AddressSearch({ query }: { query: string }) {
  const { d } = useMarket();
  const router = useRouter();
  const q = useQuery({
    queryKey: ["market-v1", d.chainId, d.market, "lookup", query],
    staleTime: 30_000,
    retry: false,
    queryFn: async ({ signal }) => {
      let address: Address;
      if (isAddress(query)) address = getAddress(query);
      else {
        const r = await fetch("/api/ens/resolve?name=" + encodeURIComponent(query), { signal });
        if (!r.ok) throw new Error("Couldn’t resolve this name.");
        const { address: resolved } = await r.json();
        if (!resolved || !isAddress(resolved) || resolved === zeroAddress) return [];
        address = getAddress(resolved);
      }
      const [actions, tokens, account] = await Promise.all([
        index(d, "limit=1&part=items&id=" + BigInt(address), signal),
        index(d, "limit=1&part=items&collection=" + address, signal),
        index(d, "limit=1&account=" + address, signal),
      ]);
      const matches: Match[] = [];
      const action = actions.items.find(i => isAddressEqual(i.address, address));
      if (action) matches.push({ href: hrefFor(action.id), title: action.name || actionLabel(address), detail: "Action" });
      if (tokens.items.some(i => i.collection && isAddressEqual(i.collection, address)))
        matches.push({ href: "/c/" + address, title: "NFT collection", detail: short(address) });
      if (!matches.length || account.items.length || account.receipts.length || account.activity.length || BigInt(account.credit || 0))
        matches.push({ href: "/a/" + address, title: "Account", detail: short(address) });
      return matches;
    },
  });
  const single = q.data?.length === 1 ? marketPath(d, q.data[0]!.href) : undefined;
  useEffect(() => {
    if (single) router.replace(single);
  }, [router, single]);
  if (q.isError) return <p className={s.notice} role="alert">
    Couldn’t look up this address. <button className={s.minor} onClick={() => q.refetch()}>Retry</button>
    {isAddress(query) && <> · <Link href={"/a/" + query}>View account</Link></>}
  </p>;
  if (q.isPending || single) return <p role="status" className={s.notice}>Looking up address…</p>;
  if (!q.data.length) return <p className={s.notice}>No Ethereum address found for this name.</p>;
  return <Results heading="Matches" items={q.data} />;
}

// A bare number may identify an Action or an NFT. A leading # always
// means an NFT number, even when a token and an Action share the same ID.
function NumberSearch({ id }: { id: string }) {
  const { d } = useMarket();
  const router = useRouter();
  const q = useQuery({
    queryKey: ["market-v1", d.chainId, d.market, "id", id],
    staleTime: 30_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const page = await index(d, "limit=1&part=items&id=" + id, signal);
      return page.items.some(i => i.id === id);
    },
  });
  const href = marketPath(d, hrefFor(id));
  useEffect(() => {
    if (q.data) router.replace(href);
  }, [q.data, href, router]);
  if (q.isError) return <p className={s.notice} role="alert">
    Couldn’t check this ID. <Link href={hrefFor(id)}>Open Action</Link> · <Link href={"/search?q=%23" + id}>Find NFT</Link>
  </p>;
  if (q.isPending || q.data) return <p role="status" className={s.notice}>Checking ID…</p>;
  return <Catalogue query={"#" + id} />;
}

function Catalogue({ query }: { query: string }) {
  const { d } = useMarket();
  const cache = useQueryClient();
  const q = useInfiniteQuery({
    // Reuse the catalogue and each token's browsing metadata across searches.
    // Read a bounded page on demand. Never poll or fan out to browser RPC.
    queryKey: ["market-v1", d.chainId, d.market, "catalogue"],
    initialPageParam: 0,
    staleTime: 30_000,
    retry: false,
    queryFn: async ({ signal, pageParam }) => {
      const page = await index(d, "part=items&limit=24&offset=" + pageParam, signal);
      const names = new Map<string, string>();
      const pending = new Map<string, ReturnType<typeof tokenOptions>>();
      for (const i of page.items) {
        if (!i.collection) continue;
        pending.set(i.collection, tokenOptions(i.collection, null));
        pending.set(i.collection + ":" + i.tokenId, tokenOptions(i.collection, i.tokenId));
      }
      const jobs = [...pending];
      let partial = false;
      while (jobs.length) {
        signal.throwIfAborted();
        await Promise.all(jobs.splice(0, 4).map(async ([key, options]) => {
          const meta = await cache.fetchQuery(options).catch(() => null);
          if (meta?.name) names.set(key, meta.name);
          else partial = true;
        }));
      }
      return { items: page.items, next: page.next, names, partial };
    },
    getNextPageParam: page => page.next ?? undefined,
  });

  const needle = query.toLowerCase().replace(/\s*#\s*/g, " ").trim();
  const matches = (value?: string | null) => !!value && value.toLowerCase().replace(/\s*#\s*/g, " ").includes(needle);
  const digits = /^#?\d+$/.test(query) ? BigInt(query.replace("#", "")) : undefined;
  const collections = new Map<string, Match>(), nfts = new Map<string, Match>(), actions = new Map<string, Match>();
  const from = "?from=" + encodeURIComponent("/search?q=" + encodeURIComponent(query));
  for (const page of q.data?.pages ?? []) for (const item of page.items) {
    const { collection, tokenId, id } = item;
    const href = hrefFor(id) + from;
    const status = !item.live ? item.totalSupply === "0" ? "Used" : "Expired" : item.asks.length ? "Listed" : "Unlisted";
    if (collection) {
      const name = page.names.get(collection);
      const token = page.names.get(collection + ":" + tokenId);
      if (name && matches(name)) collections.set(collection, {
        href: "/c/" + collection, title: name, detail: short(collection),
      });
      if (digits !== undefined
        ? tokenId === String(digits)
        : matches(token) || matches(item.name) || (name && matches(name + " #" + tokenId))) {
        nfts.set(id, { href, title: token || (name || "NFT") + " #" + tokenId, detail: short(collection) + " · " + status });
      }
    } else {
      const title = item.name || actionLabel(item.address);
      if (digits === undefined && matches(title))
        actions.set(id, { href, title, detail: short(item.address) + " · " + status });
    }
  }
  const count = collections.size + nfts.size + actions.size;
  return <>
    <Results heading="Collections" items={[...collections.values()]} />
    <Results heading="NFTs" items={[...nfts.values()]} />
    <Results heading="Actions" items={[...actions.values()]} />
    {q.isFetching && <p className={s.notice} role="status">Searching…</p>}
    {q.isError && <p className={s.notice} role="alert">Search unavailable. <button className={s.minor} onClick={() => q.refetch()}>Retry</button></p>}
    {!count && !q.isFetching && !q.isError && <p className={s.notice}>
      {q.hasNextPage ? "No matches yet." : "No matches."} <Link href="/">Browse listings</Link>
    </p>}
    {q.data?.pages.some(p => p.partial) && <p className={s.notice}>Some NFT names are unavailable. Try the collection address and NFT number.</p>}
    {q.hasNextPage && <div className={s.more}><Button variant="secondary" disabled={q.isFetching} onClick={() => q.fetchNextPage()}>Search more items</Button></div>}
  </>;
}

export function SearchResults({ query }: { query: string }) {
  const term = query.trim();
  if (!term || term.length > 128 || term === zeroAddress || term === "#")
    return <p className={s.notice}>Enter a name, number or address in Search.</p>;
  const id = /^\d+$/.test(term) ? BigInt(term) : undefined;
  return <>
    <Hero><h1 className={s.title}>Search</h1></Hero>
    <p className={s.notice}>Results for “<bdi>{term}</bdi>”</p>
    {isAddress(term) || /\.eth$/i.test(term) ? <AddressSearch query={term} />
      : id && id < receiptStart ? <NumberSearch id={String(id)} />
      : <Catalogue query={term} />}
  </>;
}
