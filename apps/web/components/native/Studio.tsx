"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { keccak256, parseAbi, type Address, type PublicClient } from "viem";
import { useAccount, usePublicClient } from "wagmi";
import { native } from "@market/protocol";
import type { demo } from "@/lib/localDemo";
import { short, amount } from "./data";
import s from "./Studio.module.css";

type Fixture = NonNullable<typeof demo>;
const abi = parseAbi([
  "function image(uint256 id) view returns (string)",
  "function current() view returns (uint16 hue, bool negative, address mixedBy)",
  "function printed() view returns (uint256)",
  "function ownerOf(uint256 id) view returns (address)",
]);
const notes = [
  "Choose a hue from 0° to 359°. Keep using it or resell the control.",
  "Set negative on or off. Each use spends one unit, even if the setting stays the same.",
  "Mint up to four NFTs per call. Each copy uses one unit and keeps the settings at mint time.",
];
async function proof(pub: PublicClient, studio: Fixture, account?: Address) {
  const blockNumber = await pub.getBlockNumber({ cacheTime: 0 });
  const ctx = { address: studio.target, abi, blockNumber };
  const [code, image, [hue, negative, mixer], printed, rows] = await Promise.all([
    pub.getCode({ address: studio.target, blockNumber }),
    pub.readContract({ ...ctx, functionName: "image", args: [0n] }),
    pub.readContract({ ...ctx, functionName: "current" }),
    pub.readContract({ ...ctx, functionName: "printed" }),
    Promise.all(
      studio.listings.map(async ({ address, label }) => {
        const market = { address: studio.market, abi: native.nativeMarketAbi, blockNumber };
        const id = BigInt(address);
        const [[seller, ask], supply, balance] = await Promise.all([
          pub.readContract({ ...market, functionName: "bestAsk", args: [id] }),
          pub.readContract({ ...market, functionName: "totalSupply", args: [id] }),
          account ? pub.readContract({ ...market, functionName: "balanceOf", args: [account, id] }) : 0n,
        ]);
        return { label, id, ask, seller, supply, balance };
      }),
    ),
  ]);
  if (!code || keccak256(code) !== studio.targetHash) throw new Error("Studio unavailable.");
  return { image, hue, negative, mixer, printed, rows };
}

function Impressions({
  studio,
  total,
  who,
}: {
  studio: Fixture;
  total: bigint;
  who: (address: Address) => string;
}) {
  const pub = usePublicClient() as PublicClient;
  const { data, isError } = useQuery({
    queryKey: ["market-v1", "impressions", studio.target, String(total)],
    queryFn: async () => {
      const blockNumber = await pub.getBlockNumber({ cacheTime: 0 });
      const ctx = { address: studio.target, abi, blockNumber };
      return Promise.all(
        Array.from({ length: Math.min(Number(total), 4) }, async (_, index) => {
          const id = total - BigInt(index);
          const [src, owner] = await Promise.all([
            pub.readContract({ ...ctx, functionName: "image", args: [id] }),
            pub.readContract({ ...ctx, functionName: "ownerOf", args: [id] }),
          ]);
          return { src, id, owner };
        }),
      );
    },
  });
  return (
    <section className={s.edition}>
      <h2>Latest prints</h2>
      {isError && <p role="alert">Could not read the printed edition.</p>}
      <div className={s.gallery}>
        {data?.map(({ src, id, owner }) => (
          <figure key={String(id)}>
            <img src={src} alt={"Interference #" + id} />
            <figcaption>
              #{String(id)} · {who(owner)}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

export default function Studio({ studio }: { studio: Fixture }) {
  const pub = usePublicClient() as PublicClient;
  const { address } = useAccount();
  const who = (a: Address) => studio.wallets.find((w) => w.address === a)?.name ?? short(a);
  const { data, isError } = useQuery({
    queryKey: ["market-v1", "studio", studio.target, address],
    queryFn: () => proof(pub, studio, address),
    refetchOnMount: "always",
    retry: 1,
  });
  return (
    <article className={s.page}>
      <div className={s.work}>
        <figure className={s.proof}>
          {data ? <img src={data.image} alt="Interference live proof" /> : <div />}
          <figcaption>
            <span>Live proof</span>
            {data && (
              <span>
                {data.hue}° · {data.negative ? "Negative" : "Positive"} · {who(data.mixer)}
              </span>
            )}
          </figcaption>
        </figure>
        <div className={s.controls}>
          <span className={s.label}>Interference / {data ? String(data.printed) : "…"} of 24 printed</span>
          <h1>Print studio</h1>
          <p>
            Trade control of the same press. Choose an Action, then buy and use it. Switch wallets above to
            try a resale.
          </p>
          {isError && <p role="alert">Studio unavailable. Check the local chain.</p>}
          {data?.rows.map(({ id, label, ask, seller, supply, balance }, i) => (
            <Link key={label} href={"/action/" + id} className={s.link}>
              <div className={s.line}>
                <h2>{label}</h2>
                <strong>{ask.orderId ? amount(ask.price) : supply ? "Unlisted" : "Used up"} ↗</strong>
              </div>
              <p>{notes[i]}</p>
              <div className={s.line}>
                <span>
                  {ask.orderId
                    ? String(ask.quantity) + " listed · Holder " + who(seller)
                    : String(supply) + " left"}
                </span>
                <span>You hold {String(balance)}</span>
              </div>
            </Link>
          ))}
        </div>
      </div>
      {data && data.printed > 0n && <Impressions studio={studio} total={data.printed} who={who} />}
      <p className={s.address}>Studio contract · {studio.target}</p>
    </article>
  );
}
