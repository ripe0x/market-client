"use client";

import { rehearsal } from "@/lib/mainnet";

import { useEffect, useState } from "react";
import Link from "./MarketLink";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { parseAbi, toFunctionSelector, isAddressEqual, type Address } from "viem";
import { native, shortAddress } from "@market/protocol";
import { Invocation, deliverySignature } from "@/app/native-preview/Invocation";
import { Button, TokenMedia } from "@/components/ui";
import { Loading, NotFound } from "@/components/screens";
import { useApi } from "@/data/hooks";
import { declaration, matchingSignature, supported } from "@/lib/actionInterface";
import { feePercent, readFeeRole, roleSignatures } from "@/lib/feeRoles";
import { releaseManifest } from "@/lib/marketRelease";
import { ActionCall } from "./ActionCall";
import dynamic from "next/dynamic";
import { useInterface } from "./useInterface";
import { rpcMessage, throttled } from "@/lib/rpcError";
import { actionLabel, useActionText, useBook } from "./data";
import { useMarket } from "./useMarket";
import { deliveryNftId } from "./receiptSource";
import { eth, Deadline, Terms, Trade, type Context, type Selection } from "./Trade";
import styles from "./Action.module.css";

const Browse = dynamic(() => import("./Browse").then(m => m.Browse));

async function readDetail({ pub, d, account }: Context, id: bigint) {
  const state = await native.inspectNativeAction(pub, d, id, account);
  const { action, spec, blockNumber } = state;
  const nftId = deliveryNftId(d, spec);
  const withdrawal =
    spec.selector === toFunctionSelector("withdraw(address,uint256)") &&
    spec.words.length === 2 &&
    spec.words[0]?.source === 3 &&
    spec.words[1]?.source === 5 &&
    isAddressEqual(spec.target, await native.paymentsAddress(pub, d, blockNumber));
  const [ownAsk, ownBid, surplus, custody, availableCredit, role, clockOffset] = await Promise.all([
    account && native.nativeOrderAt(pub, d, id, "ask", account, blockNumber),
    account && native.nativeOrderAt(pub, d, id, "bid", account, blockNumber),
    pub.getBalance({ address: action, blockNumber }),
    nftId !== undefined &&
      state.live &&
      pub
        .readContract({
          address: spec.policy,
          abi: native.nativeNftPolicyAbi,
          functionName: "actionForToken",
          args: [spec.target, nftId],
          blockNumber,
        })
        .then((current) => current === id)
        .catch(error => {
            if (throttled(error)) throw error;
            return false;
          }),
    withdrawal
      ? pub.readContract({
          address: spec.target,
          abi: native.nativePaymentsAbi,
          functionName: "creditOf",
          args: [action],
          blockNumber,
        })
      : undefined,
    readFeeRole(pub, state, releaseManifest(d)?.contracts),
    state.live && spec.deadline
      ? pub.getBlock({ blockNumber })
          .then(block => Number(block.timestamp) - Math.floor(Date.now() / 1000))
          .catch(() => undefined)
      : undefined,
  ]);
  if (role?.name === "Income" && availableCredit === undefined)
    throw new Error("Income is not bound to the Market payments contract.");
  return { ...state, nftId, ownAsk, ownBid, surplus, custody, availableCredit, role, clockOffset };
}

export function Artwork({ id, natural = false }: { id: bigint; natural?: boolean }) {
  const ctx = useMarket();
  const art = useQuery({
    queryKey: ["v1-art", ctx.d.chainId, ctx.d.market, String(id)],
    queryFn: async () => {
      const uri = await ctx.pub.readContract({
        address: ctx.d.market,
        abi: parseAbi(["function uri(uint256) view returns (string)"]),
        functionName: "uri",
        args: [id],
      });
      const prefix = "data:application/json;base64,";
      if (!uri.startsWith(prefix)) return null;
      const bytes = Uint8Array.from(atob(uri.slice(prefix.length)), c => c.charCodeAt(0));
      const image = JSON.parse(new TextDecoder().decode(bytes)).image;
      return typeof image === "string" && /^data:image\/svg\+xml;base64,[a-zA-Z0-9+/]+=*$/.test(image)
        ? image
        : null;
    },
    retry: false,
    staleTime: Infinity,
  });
  return art.data ? <TokenMedia natural={natural} src={art.data} alt="Action artwork" /> : null;
}

function Book({
  ctx,
  id,
  side,
  choose,
  hold,
  sellable,
  buyLabel,
  holdLabel,
}: {
  ctx: Context;
  id: bigint;
  side: "ask" | "bid";
  sellable: boolean;
  buyLabel?: string;
  holdLabel?: string;
  choose?: (maker: Address, order: native.NativeOrder) => void;
  hold?: (maker: Address, order: native.NativeOrder) => void;
}) {
  const [cursor, setCursor] = useState(0n);
  const query = useQuery({
    queryKey: ["v1-orders", ctx.d.market, ctx.d.chainId, String(id), side, String(cursor), ctx.refresh],
    queryFn: () => native.nativeOrders(ctx.pub, ctx.d, id, side, cursor),
    retry: false,
    refetchInterval: 20000,
  });
  const data = query.data;
  return (
    <div className={styles.stack}>
      <h2>{side === "ask" ? "Listings" : "Offers"}</h2>
      {query.error && (
        <p role="alert">
          Could not load this page.{" "}
          <Button variant="text" onClick={() => query.refetch()}>
            Retry
          </Button>
        </p>
      )}
      {query.isLoading && <p>Reading orders…</p>}
      {data && !data.rows.length && <p>No open orders here.</p>}
      {data?.rows.map(({ maker, order }) => {
        const own = maker.toLowerCase() === ctx.account?.toLowerCase();
        return (
          <div className={styles.row} key={maker}>
            <span title={maker}>{own ? "You" : shortAddress(maker)}</span>
            <span>
              {String(order.quantity)} × {eth(order.price)}
            </span>
            {!own && choose && (side === "ask" || sellable) && (
              <Button variant="secondary" onClick={() => choose(maker, order)}>
                {side === "ask" ? buyLabel : "Accept offer"}
              </Button>
            )}
            {!own && hold && (
              <Button variant="secondary" onClick={() => hold(maker, order)}>
                {holdLabel}
              </Button>
            )}
          </div>
        );
      })}
      <div className={styles.actions}>
        {!!cursor && (
          <Button variant="text" onClick={() => setCursor(0n)}>
            First page
          </Button>
        )}
        {!!data?.next && (
          <Button variant="text" onClick={() => setCursor(data.next)}>
            Next page
          </Button>
        )}
      </div>
    </div>
  );
}

export function Detail({ id }: { id: bigint }) {
  const ctx = useMarket();
  const { chainId } = useAccount();
  const [manual, setManual] = useState("");
  return (
    <ActionPanel
      key={ctx.d.chainId + ":" + ctx.d.market + ":" + String(id) + ":" + ctx.account + ":" + chainId}
      manual={manual}
      setManual={setManual}
      ctx={ctx}
      id={id}
    />
  );
}

// Indexed orders are for display only. Never pass one to the trade form.
function IndexedAction({ id, retry, busy }: { id: bigint; retry: () => void; busy: boolean }) {
  const q = useBook({ id: String(id) }, "items");
  const page = q.data?.pages[0];
  const item = page?.items.find(row => row.id === String(id));
  const ask = item?.live && item.asks[0];
  return (
    <article className={styles.editor}>
      <h1><bdi>{item?.name || (item?.collection ? "NFT #" + item.tokenId : "Action #" + id)}</bdi></h1>
      {item && page && (
        <>
          <p className={styles.mono}>Read only · Indexed through block {page.block}</p>
          {ask && (
            <div className={styles.price}>
              <div className={styles.row}>
                <span>{BigInt(item.valuePerUnit) ? "Buy and use one unit" : "Asking price per unit"}</span>
                <strong>{eth(BigInt(ask.price) + BigInt(item.valuePerUnit))}</strong>
              </div>
              {!!BigInt(item.valuePerUnit) && (
                <p className={styles.hint}>{eth(BigInt(ask.price))} to buy + {eth(BigInt(item.valuePerUnit))} to use per unit</p>
              )}
            </div>
          )}
          <div className={styles.issuerText}>
            <p className={styles.mono}>Issuer · <Link href={"/a/" + item.issuer}>{shortAddress(item.issuer, 8, 6)}</Link></p>
            {item.description && <p dir="auto">{item.description}</p>}
          </div>
        </>
      )}
      <p role="status">
        The network is busy. Trading is paused until we can verify the live terms.
        We’ll retry automatically.{" "}
        <Button variant="text" disabled={busy} onClick={retry}>{busy ? "Checking…" : "Retry now"}</Button>
      </p>
    </article>
  );
}

function ActionPanel({
  ctx,
  id,
  manual,
  setManual,
}: {
  ctx: Context;
  id: bigint;
  manual: string;
  setManual: (s: string) => void;
}) {
  const { account, d } = ctx;
  const { openConnectModal } = useConnectModal();
  const [selected, setSelected] = useState<Selection & { signature: string }>();
  const [success, setSuccess] = useState<{ message: string; receiptId?: bigint }>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const q = useQuery({
    queryKey: ["market-v1", "detail", d.chainId, d.market, String(id), account],
    queryFn: () => readDetail(ctx, id),
    refetchInterval: query => selected ? false : throttled(query.state.error) ? 30000 : 18000,
    refetchOnWindowFocus: !selected,
    retry: false,
  });
  const info = q.data;
  const loaded = !!info;
  useEffect(() => {
    if (loaded && window.location.hash === "#trade")
      document.getElementById("trade")?.scrollIntoView({ block: "center" });
  }, [loaded, account]);
  useEffect(() => {
    if (success) document.getElementById("trade-success")?.focus();
  }, [success]);
  const text = useActionText(ctx, info?.id, info?.blockNumber);
  const nftId = info?.nftId;
  const lookup = useInterface(nftId === undefined && !info?.role ? info?.spec.target : undefined);
  const meta = useApi<{ name: string | null; image: string | null }>(
    nftId === undefined ? null : "/api/nfts/token?nft=" + info!.spec.target + "&id=" + String(nftId),
  );
  if (!selected && throttled(q.error))
    return <IndexedAction id={id} retry={() => q.refetch()} busy={q.isFetching} />;
  if (!info)
    return q.isLoading ? (
      <Loading label="Reading Action" />
    ) : (
      <NotFound
        title="Action unavailable"
        note={
          <>
            {rpcMessage(q.error, "Could not read this Action.")}{" "}
            <Button variant="text" onClick={() => q.refetch()}>
              Try again
            </Button>
          </>
        }
      />
    );
  const { spec, action, issuer, live, expired, supply, balance, ownAsk, ownBid, custody, surplus } = info;
  const published =
    lookup.data?.runtimeHash === spec.targetHash
      ? matchingSignature(spec, lookup.data.signatures)
      : undefined;
  const nft = nftId !== undefined;
  const role = info.role;
  const entered = declaration(manual);
  const missingPayable = !!spec.valuePerUnit && supported(entered) &&
    entered.stateMutability !== "payable" && toFunctionSelector(entered) === spec.selector;
  const signature = role ? roleSignatures[role.name] : manual.trim() || published || "";
  const buyLabel = nft ? "Buy NFT" : role?.name === "Income" ? "Buy and withdraw" : role ? "Buy and set fee" : "Buy and use";
  const holdLabel = nft ? "Buy the Action only" : "Buy and hold";
  const useLabel = nft ? "Take delivery" : role?.name === "Income" ? "Withdraw fees" : role ? "Change fee" : "Use Action";
  const emptyIncome = role?.name === "Income" && info.availableCredit === 0n;
  const [seller, ask] = info.ask;
  const [bidder, bid] = info.bid;
  const held = !!balance;
  const callable = info.availability !== "check-failed-or-unavailable" && (!nft || custody);
  const ready = live && callable;
  const canBuy = ready && !!ask.orderId && seller.toLowerCase() !== account?.toLowerCase();
  const canSell = ready && held && !!bid.orderId && bidder.toLowerCase() !== account?.toLowerCase();
  const choose = (sel: Selection) => {
    setSelected({ ...sel, signature });
    setSuccess(undefined);
  };
  const purchase = (maker: Address, order: native.NativeOrder) =>
    choose({ kind: "useOnBuy", title: buyLabel, maker, order });
  const hold = (maker: Address, order: native.NativeOrder) =>
    choose({ kind: "buy", title: holdLabel, maker, order });
  const accept = (maker: Address, order: native.NativeOrder) =>
    choose({ kind: "sell", title: "Accept offer", maker, order });
  const own = !!ownAsk?.orderId;
  const offered = !!ownBid?.orderId;
  const title = nft ? meta.data?.name || "NFT #" + String(nftId) : role?.name || text?.name || actionLabel(action);
  const generic = !nft && !role;
  const listed = live && !!ask.orderId;
  const differentHolder = listed && seller.toLowerCase() !== issuer.toLowerCase();
  const status = !live ? expired ? "Expired" : "Exhausted"
    : nft ? "NFT delivery" : role ? "Market fee" : spec.consumable ? "Consumable" : "Reusable";
  return (
    <article className={nft ? styles.wrap : styles.wrap + " " + styles.single}>
      <Link className={styles.back} href={nft ? "/" : "/actions"}>
        {nft ? "← Listings" : "← Actions"}
      </Link>
      <div className={nft ? styles.layout : styles.content}>
        {nft && (
          <div className={styles.stack}>
            {meta.data?.image ? (
              <TokenMedia natural src={meta.data.image} alt={title} />
            ) : !meta.isLoading && <p>NFT image unavailable</p>}
            <p className={styles.mono}>
              <Link href={"/c/" + spec.target} title={spec.target}>Collection · {shortAddress(spec.target, 8, 6)}</Link>
              {" · "}#{String(nftId)}
            </p>
          </div>
        )}
        <div className={styles.stack}>
          <div className={styles.intro}>
            <div>
              <div className={styles.kicker}>
                {status}
                {nft && live && (custody ? " · In custody" : " · Custody unconfirmed")}
                {generic && listed && spec.supply > 1n && " · " + ask.quantity + " listed here"}
              </div>
              <h1><bdi>{title}</bdi></h1>
            </div>
            {!nft && <div className={styles.thumbnail}><Artwork id={id} natural /></div>}
          </div>
          {text && !role && (
            <div className={styles.issuerText}>
              {nft && <strong>Action · <bdi>{text.name}</bdi></strong>}
              {text.description && <p dir="auto">{text.description}</p>}
              <p className={styles.hint}>
                {listed && !differentHolder ? "Text by issuer and holder" : "Text by issuer"} · <Link href={"/a/" + issuer}>{shortAddress(issuer, 8, 6)}</Link>
              </p>
            </div>
          )}
          {role && (
            <>
              <p>
                {role.name === "Income"
                  ? "The holder can withdraw NFT fees to any address. Withdrawing leaves the holder in control of future fees."
                  : "The holder sets the fee for new NFT delivery Actions. Existing units keep their original fee, even on resale."}
              </p>
              <dl className={styles.list}>
                {role.name === "Income" && info.availableCredit !== undefined && (
                  <>
                    <dt>Available fees</dt>
                    <dd>{eth(info.availableCredit)}</dd>
                  </>
                )}
                <dt>Current NFT fee</dt>
                <dd>{feePercent(role.bps)}</dd>
                <dt>{role.name === "Income" ? "Fee controlled by" : "Fees credited to"}</dt>
                <dd>
                  <Link href={"/action/" + role.otherId}>{role.name === "Income" ? "Rate" : "Income"} ↗</Link>
                </dd>
              </dl>
            </>
          )}
          {success && (
            <p role="status" id="trade-success" tabIndex={-1}>
              {success.message}{" "}
              {success.receiptId ? (
                <Link href={"/receipt/" + success.receiptId}>View receipt ↗</Link>
              ) : (
                <Link href="/yours">View yours</Link>
              )}
            </p>
          )}
          {q.error && (
            <p role="alert">
              Could not refresh these terms.{" "}
              <Button variant="text" onClick={() => q.refetch()}>
                Retry
              </Button>
            </p>
          )}
          {!selected && (
            <>
              {live && (
                <div className={styles.price}>
                  <div className={styles.row}>
                    <span>{generic && listed ? "Buy and use one unit" : "Asking price"}</span>
                    <strong>{listed ? eth(ask.price + (generic ? spec.valuePerUnit : 0n)) : "Unlisted"}</strong>
                  </div>
                  {generic && !!spec.valuePerUnit && (
                    <p className={styles.hint}>
                      {listed && eth(ask.price) + " to buy + "}{eth(spec.valuePerUnit)} to use per unit
                    </p>
                  )}
                  {listed && (!text || differentHolder || role) && (
                    <p className={styles.hint}>
                      Holder at this price · <Link href={"/a/" + seller}>{shortAddress(seller, 8, 6)}</Link>
                      {differentHolder && generic && ". The issuer may have set the initial price."}
                    </p>
                  )}
                </div>
              )}
              <dl className={styles.list}>
                {live && !!bid.orderId && (
                  <>
                    <dt>{nft || role ? "Highest offer" : "Highest offer per unit"}</dt>
                    <dd>{eth(bid.price)}</dd>
                  </>
                )}
                {live && !!spec.deadline && (
                  <>
                    <dt>Expires</dt>
                    <dd><Deadline deadline={spec.deadline} offset={info.clockOffset} /></dd>
                  </>
                )}
                {!role && info.availableCredit !== undefined && (
                  <>
                    <dt>Action credit</dt>
                    <dd>{eth(info.availableCredit)}</dd>
                  </>
                )}
                {held && (
                  <>
                    <dt>You hold</dt>
                    <dd>{String(balance)} {balance === 1n ? "unit" : "units"}</dd>
                  </>
                )}
                {own && (
                  <>
                    <dt>Your listing</dt>
                    <dd>
                      {String(ownAsk.quantity)} × {eth(ownAsk.price)}
                    </dd>
                  </>
                )}
                {offered && (
                  <>
                    <dt>Your offer</dt>
                    <dd>
                      {String(ownBid.quantity)} × {eth(ownBid.price)}
                    </dd>
                  </>
                )}
              </dl>
              {!live && (
                <p>
                  {expired
                    ? "Expired units can still be transferred. You can no longer use or trade them here."
                    : "All units have been used."}{" "}
                  {offered && "Cancel your unfilled offer to release its ETH as credit."}
                </p>
              )}
              {live && !callable && (
                <p>Availability could not be verified. Existing orders can still be canceled.</p>
              )}
              {live && emptyIncome && <p>There are no fees to withdraw yet.</p>}
              {nft && canBuy && (
                <p className={styles.hint}>Buy NFT delivers it now. Buying only the Action leaves the NFT in custody.</p>
              )}
              {live && callable && generic && (
                <p className={styles.hint}>
                  {!matchingSignature(spec, [signature])
                    ? "Unknown function. Check the target in Technical details before paying."
                    : manual.trim()
                      ? "Using your declaration. Check the target before paying."
                      : "Check the Action’s permissions on the target before paying."}
                </p>
              )}
              {account ? (
                <div id="trade" tabIndex={-1} className={styles.actions}>
                  {canBuy && (
                    <>
                      <Button size="medium" disabled={emptyIncome} onClick={() => purchase(seller, ask)}>
                        {buyLabel}
                      </Button>
                      <Button size="medium" variant="secondary" onClick={() => hold(seller, ask)}>
                        {holdLabel}
                      </Button>
                    </>
                  )}
                  {ready && held && (
                    <>
                      <Button
                        size="medium"
                        disabled={emptyIncome}
                        onClick={() => choose({ kind: "use", title: useLabel })}
                      >
                        {useLabel}
                      </Button>
                      <Button
                        size="medium"
                        variant="secondary"
                        onClick={() =>
                          choose({
                            kind: "ask",
                            title: own ? "Edit listing" : "List for sale",
                            order: ownAsk,
                          })
                        }
                      >
                        {own ? "Edit listing" : "List for sale"}
                      </Button>
                    </>
                  )}
                  {canSell && (
                    <Button size="medium" variant="secondary" onClick={() => accept(bidder, bid)}>
                      Accept offer
                    </Button>
                  )}
                  {own && (
                    <Button
                      size="medium"
                      variant="secondary"
                      onClick={() => choose({ kind: "cancelAsk", title: "Cancel listing", order: ownAsk })}
                    >
                      Cancel listing
                    </Button>
                  )}
                  {ready && (!held || spec.supply > 1n || offered) && (
                    <Button
                      size="medium"
                      variant="secondary"
                      onClick={() =>
                        choose({
                          kind: offered ? "replaceBid" : "bid",
                          title: offered ? "Edit offer" : "Make offer",
                          order: ownBid,
                        })
                      }
                    >
                      {offered ? "Edit offer" : "Make offer"}
                    </Button>
                  )}
                  {offered && (
                    <Button
                      size="medium"
                      variant="secondary"
                      onClick={() => choose({ kind: "cancelBid", title: "Cancel offer", order: ownBid })}
                    >
                      Cancel offer
                    </Button>
                  )}
                  {held && (
                    <Button
                      size="medium"
                      variant="secondary"
                      onClick={() => choose({ kind: "transfer", title: "Transfer" })}
                    >
                      Transfer
                    </Button>
                  )}
                  {!!surplus && (
                    <Button
                      size="medium"
                      variant="secondary"
                      onClick={() => choose({ kind: "sweepSurplus", title: "Sweep surplus" })}
                    >
                      Sweep surplus
                    </Button>
                  )}
                </div>
              ) : rehearsal ? null : (
                <Button size="medium" onClick={openConnectModal}>
                  Connect wallet
                </Button>
              )}
            </>
          )}
          {selected && account && (
            <Trade
              role={role}
              availableCredit={info.availableCredit}
              ctx={ctx}
              info={info}
              nftId={nftId}
              signature={selected.signature}
              selected={selected}
              onBack={() => {
                setSelected(undefined);
                requestAnimationFrame(() => document.getElementById("trade")?.focus());
              }}
              onDone={(message, receiptId) => {
                setSuccess({ message, receiptId });
                setSelected(undefined);
              }}
            />
          )}
        </div>
      </div>
      {live && !selected && (
        <details className={styles.fold} onToggle={(e) => setExpanded(e.currentTarget.open)}>
          <summary>All listings and offers</summary>
          {expanded && (
            <div className={styles.books}>
              <Book
                id={id}
                ctx={ctx}
                side="ask"
                sellable={held}
                choose={account && ready && !emptyIncome ? purchase : undefined}
                buyLabel={buyLabel}
                holdLabel={holdLabel}
                hold={account && ready ? hold : undefined}
              />
              <Book
                id={id}
                ctx={ctx}
                side="bid"
                sellable={held}
                choose={account && ready ? accept : undefined}
              />
            </div>
          )}
        </details>
      )}
      <details className={styles.fold}>
        <summary>Technical details</summary>
        {generic ? (
          <ActionCall
            spec={spec}
            signature={selected?.signature ?? signature}
            withdrawal={info.availableCredit !== undefined}
            origin={manual.trim() ? "Entered declaration" : (lookup.data?.source ?? "Raw selector")}
          >
            {!selected && (
              <>
                <label>
                  Solidity declaration (optional)
                  <input
                    value={manual}
                    spellCheck={false}
                    maxLength={4096}
                    placeholder={published || "function mint(address to, uint256 quantity)"}
                    onChange={(e) => setManual(e.target.value)}
                  />
                </label>
                <p className={styles.hint}>
                  {missingPayable
                    ? "This Action sends ETH. Verify that the function is payable before using its declaration."
                    : manual.trim() && !matchingSignature(spec, [manual])
                      ? "Declaration does not match. Showing raw arguments."
                      : "Names describe the call. Check permissions on the target."}
                </p>
              </>
            )}
          </ActionCall>
        ) : (
          <Invocation spec={spec} signature={nft ? deliverySignature : signature} />
        )}
        <p className={styles.hint}>The target sees the Action address as the caller. Check its permissions before use.</p>
        <Terms spec={spec} />
        <dl className={styles.list}>
          <dt>Action</dt>
          <dd>{action}</dd>
          <dt>Issuer</dt>
          <dd>{issuer}</dd>
          <dt>Units outstanding</dt>
          <dd>{String(supply)}</dd>
          <dt>Commitment</dt>
          <dd>{info.commitment}</dd>
          <dt>Observed block</dt>
          <dd>{String(info.blockNumber)}</dd>
        </dl>
      </details>
      {!selected && (
        <details className={styles.fold} onToggle={e => setHistoryOpen(e.currentTarget.open)}>
          <summary>Activity</summary>
          {historyOpen && <Browse section="detail" id={String(id)} />}
        </details>
      )}
    </article>
  );
}
