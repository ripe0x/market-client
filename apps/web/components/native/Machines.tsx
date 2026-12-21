"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { native } from "@market/protocol";
import { encodeFunctionData, formatEther, type Address, type Hex } from "viem";
import { demo } from "@/lib/localDemo";
import { type Machine, type Fork, machineAbi as abi } from "@/lib/machineDemo";
import { Button } from "@/components/ui";
import { short } from "./data";
import { useMarket } from "./useMarket";
import { useMachineArt } from "./useMachineArt";
import s from "./Studio.module.css";
import css from "./Machines.module.css";

const name = (address: Address) => demo!.wallets.find((w) => w.address === address)?.name ?? short(address);
const eth = (v: bigint) => formatEther(v) + " ETH";
export default function Machines({ fork }: { fork: Fork }) {
  const search = useSearchParams();
  const machine = fork.machines.find((m) => String(m.tokenId) === search.get("id")) ?? fork.machines[0]!;
  return (
    <section className={s.page}>
      <nav className={css.tabs} aria-label="To Be A Machine">
        {fork.machines.map((m) => (
          <Link
            key={m.tokenId}
            aria-current={m === machine ? "page" : undefined}
            href={"/machines?id=" + m.tokenId}
          >
            Machine #{m.tokenId}
          </Link>
        ))}
      </nav>
      <Viewer key={machine.target} m={machine} fork={fork} />
    </section>
  );
}

function Viewer({ fork, m }: { fork: Fork; m: Machine }) {
  const { pub, d, transact, pending, account } = useMarket();
  const [choice, choose] = useState<{ hash: Hex; height: bigint }>();
  const [status, report] = useState("");
  const id = BigInt(m.tokenId),
    action = BigInt(m.action);
  const query = useQuery({
    queryKey: ["market-v1", "machine", m.target],
    refetchInterval: 5000,
    queryFn: async () => {
      const head = await pub.getBlock();
      const blockNumber = head.number;
      const original = { address: fork.machine, abi, args: [id], blockNumber } as const;
      const wrap = { address: m.target, abi, blockNumber } as const;
      const market = { address: d.market, abi: native.nativeMarketAbi, blockNumber } as const;
      const [locked, depositor, owner] = await Promise.all([
        pub.readContract({ ...original, functionName: "isLocked" }),
        pub.readContract({ ...wrap, functionName: "depositor" }),
        pub.readContract({ ...original, functionName: "ownerOf" }),
      ]);
      if (locked) {
        const [
          hash,
          height,
          settler,
          editionClaimed,
          originalClaimed,
          income,
          [printer, until, , copies, units],
        ] = await Promise.all([
          pub.readContract({ ...original, functionName: "lockBlockHash" }),
          pub.readContract({ ...original, functionName: "lockBlockNumber" }),
          pub.readContract({ ...wrap, functionName: "settler" }),
          pub.readContract({ ...wrap, functionName: "editionClaimed" }),
          pub.readContract({ ...wrap, functionName: "originalClaimed" }),
          pub.readContract({ ...wrap, functionName: "income" }),
          pub.readContract({ ...original, address: fork.editions, functionName: "getEditionInfo" }),
        ]);
        if (printer !== m.target || !head.baseFeePerGas) throw Error("Check edition");
        return {
          locked: true as const,
          depositor,
          owner,
          settler,
          editionClaimed,
          originalClaimed,
          income,
          until,
          copies,
          open: head.timestamp <= until,
          cap: (units * head.baseFeePerGas * 9n) / 8n + units,
          frames: [{ hash, height }],
          blockNumber,
        };
      }
      // Start with real Ethereum frames. Roll onto local blocks once those are near the hash limit.
      const age = blockNumber - BigInt(fork.block);
      const anchor = BigInt(fork.block) + (age / 240n) * 240n - (age >= 240n ? 1n : 0n);
      const [frames, balances, [, ask], [, bid]] = await Promise.all([
        Promise.all(
          Array.from({ length: 6 }, async (_, i) => {
            const height = anchor - BigInt(i);
            const { hash } = await pub.getBlock({ blockNumber: height });
            if (
              (await pub.readContract({ ...wrap, functionName: "frameBlock", args: [BigInt(hash)] })) !==
              height
            )
              throw Error("Frame unavailable");
            return { height, hash };
          }),
        ),
        Promise.all(
          demo!.wallets.map((w) =>
            pub.readContract({ ...market, functionName: "balanceOf", args: [w.address, action] }),
          ),
        ),
        pub.readContract({ ...market, functionName: "bestAsk", args: [action] }),
        pub.readContract({ ...market, functionName: "bestBid", args: [action] }),
      ]);
      const holder = demo!.wallets.find((_, i) => balances[i] === 1n);
      return { locked: false as const, depositor, owner, frames, holder, ask, bid, blockNumber };
    },
  });
  const data = query.data;
  const frames = data?.frames ?? [];
  const outside = !!choice && data && !data.locked && !frames.some((f) => f.hash === choice.hash);
  const expired = outside && choice.height + 256n <= data.blockNumber;
  const options = outside && !expired ? [choice, ...frames] : frames;
  const { art, failed } = useMachineArt(
    m,
    fork.calibration,
    options.map((f) => f.hash),
  );
  if (query.isError)
    return (
      <p role="alert">Could not verify the Machine at the current fork block. Check Anvil and reload.</p>
    );
  if (!data) return <p role="status">Reading Machine #{m.tokenId}…</p>;
  const frame = (!data.locked && choice) || data.frames[0]!;
  const path = "/action/" + action;
  const params = new URLSearchParams({
    chain: String(d.chainId),
    market: d.market,
    action: String(action),
    number: frame.hash,
  });
  const canUse = !expired && !!art[frame.hash];
  async function collect(fn: "claimOriginal" | "claimEdition" | "mintEdition", value = 0n) {
    if (!account) return;
    report("");
    try {
      const mint = fn === "mintEdition";
      const call = mint
        ? { to: fork.editions, data: encodeFunctionData({ abi, functionName: fn, args: [id, 1n] }), value }
        : { to: m.target, data: encodeFunctionData({ abi, functionName: fn, args: [account] }), value };
      await transact(mint ? "Mint edition" : "Claim artwork", async ({ send, address }) => {
        if (address !== account) throw Error();
        await pub.call({ ...call, account });
        return send(call);
      });
      report("Transaction confirmed.");
    } catch {
      report("The transaction did not confirm. Check the current owner and edition window before retrying.");
    }
  }
  return (
    <div className={s.work}>
      <figure>
        {expired ? (
          <div className={css.wait} role="status">
            This frame has expired. Choose a new frame below.
          </div>
        ) : art[frame.hash] ? (
          <img alt={"Machine #" + m.tokenId + " at block " + frame.height} src={art[frame.hash]} />
        ) : (
          <div className={css.wait} role="status">
            {failed ? "Unable to load the TBAM sketch." : "Rendering frame…"}
          </div>
        )}
        {!data.locked && (
          <div className={css.strip} aria-label="Choose a frame">
            {options.map((f) => (
              <button
                type="button"
                key={f.hash}
                aria-pressed={frame.hash === f.hash}
                aria-label={"Block " + f.height}
                disabled={!art[f.hash]}
                onClick={() => choose(f)}
              >
                {art[f.hash] && <img alt="" src={art[f.hash]} />}
              </button>
            ))}
          </div>
        )}
        <figcaption>
          <span>
            {data.locked ? "Locked" : frame.height <= BigInt(fork.block) ? "Ethereum" : "Local fork"} · Block{" "}
            {frame.height.toLocaleString("en-US")}
          </span>
          {!data.locked && !expired && (
            <span>{String(frame.height + 256n - data.blockNumber)} blocks left</span>
          )}
        </figcaption>
        <code className={css.hash}>{frame.hash}</code>
      </figure>
      <section className={s.controls}>
        <div className={s.label}>To Be A Machine · {data.locked ? "Settled" : "Live"}</div>
        <h1>Machine #{m.tokenId}</h1>
        <p>
          {data.locked
            ? "TBAM has locked this block hash. The collector can take back the original. The settler receives the first edition and all paid mint proceeds."
            : "Choose the last frame this Machine will ever show. Hold the Action, sell it or use it once to settle. The settler gets the first edition and the proceeds from the next 24 hours of mints."}
        </p>
        <dl className={css.rows}>
          <div>
            <dt>Collector</dt>
            <dd title={data.depositor}>{short(data.depositor)}</dd>
          </div>
          <div>
            <dt>Original</dt>
            <dd title={data.owner}>
              {data.owner === m.target ? "In custody · " + short(data.owner) : name(data.owner)}
            </dd>
          </div>
          {data.locked ? (
            <>
              <div>
                <dt>Settler</dt>
                <dd>{name(data.settler)}</dd>
              </div>
              <div>
                <dt>First edition</dt>
                <dd>{data.editionClaimed ? "Claimed" : "Ready to claim"}</dd>
              </div>
              <div>
                <dt>Copies minted</dt>
                <dd>{String(data.copies)}</dd>
              </div>
              <div>
                <dt>Mint income</dt>
                <dd>{eth(data.income)}</dd>
              </div>
            </>
          ) : (
            <>
              <div>
                <dt>Action holder</dt>
                <dd>{data.holder?.name ?? "Other wallet"}</dd>
              </div>
              <div>
                <dt>Action term</dt>
                <dd>No expiration</dd>
              </div>
              <div>
                <dt>Asking price</dt>
                <dd>{data.ask.quantity ? eth(data.ask.price) : "Unlisted"}</dd>
              </div>
              {!!data.bid.quantity && (
                <div>
                  <dt>Best offer</dt>
                  <dd>{eth(data.bid.price)}</dd>
                </div>
              )}
            </>
          )}
        </dl>
        {data.locked ? (
          <div className={css.actions}>
            {account === data.depositor && !data.originalClaimed && (
              <Button disabled={pending} onClick={() => collect("claimOriginal")}>
                Claim original
              </Button>
            )}
            {account === data.settler && !data.editionClaimed && (
              <Button disabled={pending} onClick={() => collect("claimEdition")}>
                Claim first edition
              </Button>
            )}
            {data.open ? (
              <>
                <Button
                  disabled={!account || pending}
                  variant="secondary"
                  onClick={() => collect("mintEdition", data.cap)}
                >
                  Mint one edition
                </Button>
                <p>
                  Send up to {eth(data.cap)} before gas. TBAM charges 40,000 × the block base fee and returns
                  the excess. Minting ends {new Date(Number(data.until) * 1000).toUTCString()}.
                </p>
              </>
            ) : (
              <p>Minting has closed.</p>
            )}
            <Link href={path}>View used Action ↗</Link>
            <Link href="/yours">Your receipts and credits ↗</Link>
            {status && <span role="status">{status}</span>}
          </div>
        ) : (
          <>
            <Button size="medium" block href={canUse ? path + "?" + params : path}>
              {canUse ? "Open Action with this frame" : "View Action"} ↗
            </Button>
            <p className={css.note}>
              Only the selected frame has a time limit. The original stays in custody until someone settles,
              even if the listing is canceled.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
