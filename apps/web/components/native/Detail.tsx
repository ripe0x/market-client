"use client";

import { rehearsal } from "@/lib/mainnet";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ShareListing } from "./ShareListing";
import { backTo, takeIntent, type TradeIntent } from "./tradeIntent";
import Link from "./MarketLink";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { erc721Abi, isAddressEqual, toFunctionSelector, type Address, type Hex } from "viem";
import { TxLink } from "./TxLink";
import { native, shortAddress } from "@market/protocol";
import { Invocation, deliverySignature } from "@/app/native-preview/Invocation";
import { Button, TokenMedia } from "@/components/ui";
import { Loading, NotFound } from "@/components/screens";
import { declaration, matchingSignature, supported } from "@/lib/actionInterface";
import { feePercent, roleSignatures } from "@/lib/feeRoles";
import { marketView, sharedViews } from "@/lib/marketView";
import { ActionCall } from "./ActionCall";
import dynamic from "next/dynamic";
import { useInterface } from "./useInterface";
import { readMessage, throttled } from "@/lib/rpcError";
import { actionLabel, useActionText, useBook, useToken } from "./data";
import { useMarket } from "./useMarket";
import { readArtwork, readDetail, readUseTest } from "./readViews";
import { eth, Deadline, Terms, Trade, type Context, type Selection, type TradeDraft } from "./Trade";
import styles from "./Action.module.css";

const Browse = dynamic(() => import("./Browse").then(m => m.Browse));

export function Artwork({ id, natural = false }: { id: bigint; natural?: boolean }) {
  const ctx = useMarket();
  const art = useQuery({
    queryKey: ["v1-art", ctx.d.chainId, ctx.d.market, String(id)],
    queryFn: () => marketView(ctx.d, "art/" + id, () => readArtwork(ctx, id)),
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
    queryFn: () => marketView(ctx.d, side + "/" + id + "?cursor=" + cursor,
      () => native.nativeOrders(ctx.pub, ctx.d, id, side, cursor)),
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
      {query.isLoading && <p>Loading…</p>}
      {data && !data.rows.length && <p>No open orders here.</p>}
      {data?.rows.map(({ maker, order }) => {
        const own = maker.toLowerCase() === ctx.account?.toLowerCase();
        return (
          <div className={styles.row} key={maker}>
            <span title={maker}>{own ? "You" : shortAddress(maker)}</span>
            <span>
              {order.quantity > 1n ? String(order.quantity) + " at " + eth(order.price) + " each" : eth(order.price)}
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

type Choice = Selection & { signature: string; draft?: TradeDraft };

export function Detail({ id }: { id: bigint }) {
  const ctx = useMarket();
  return <DetailSession key={ctx.d.chainId + ":" + ctx.d.market + ":" + id} ctx={ctx} id={id} />;
}

function DetailSession({ ctx, id }: { ctx: Context; id: bigint }) {
  const { chainId } = useAccount();
  const [manual, setManual] = useState("");
  const [resume, setResume] = useState<Choice>();
  const connected = !!ctx.account && chainId === ctx.d.chainId;
  // Only preserve an unsigned choice and its inputs through initial connection.
  // Re-inspect the Action and require a fresh review in the connected session.
  useEffect(() => {
    if (connected) setResume(undefined);
  }, [connected]);
  return (
    <ActionPanel
      key={ctx.account + ":" + chainId}
      manual={manual}
      setManual={setManual}
      ctx={ctx}
      id={id}
      initial={connected ? resume : undefined}
      setResume={setResume}
    />
  );
}

function OpenIntent({ id, choices, choose }: {
  id: bigint;
  choices: Partial<Record<TradeIntent, Selection>>;
  choose: (selection: Selection) => void;
}) {
  const query = useSearchParams();
  useEffect(() => {
    const intent = takeIntent(String(id), query.get("intent"));
    const choice = intent && choices[intent];
    if (choice) choose(choice);
  }, [id, query, choices, choose]);
  return null;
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
          <p className={styles.mono}>Prices may be out of date</p>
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
            <p className={styles.mono}>Created by <Link href={"/a/" + item.issuer}>{shortAddress(item.issuer, 8, 6)}</Link></p>
            {item.description && <p dir="auto">{item.description}</p>}
          </div>
        </>
      )}
      <p role="status">
        The network is busy. You can buy or sell here once the live price loads.
        This page keeps trying.{" "}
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
  initial,
  setResume,
}: {
  ctx: Context;
  id: bigint;
  manual: string;
  setManual: (s: string) => void;
  initial?: Choice;
  setResume: (draft?: Choice) => void;
}) {
  const { account, d } = ctx;
  const { openConnectModal } = useConnectModal();
  const back = backTo(useSearchParams().get("from"));
  const [selected, setSelected] = useState<Choice | undefined>(initial);
  const rememberDraft = useCallback((draft: TradeDraft) => {
    if (!account && selected) setResume({ ...selected, draft });
  }, [account, selected, setResume]);
  const [success, setSuccess] = useState<{ message: string; hash: Hex; receiptId?: bigint; kind: Selection["kind"] }>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Selecting an operation switches to a fresh direct inspection before
  // showing the transaction form. Never carry API terms into a signing flow.
  const preparing = !!selected && !!account && !!sharedViews(d);
  const q = useQuery({
    queryKey: ["market-v1", "detail", d.chainId, d.market, String(id), account, preparing],
    queryFn: () => preparing ? readDetail(ctx, id) : marketView(d,
      "action/" + id + (account ? "?account=" + account : ""), () => readDetail(ctx, id)),
    gcTime: preparing ? 0 : undefined,
    refetchInterval: query => selected ? false : throttled(query.state.error) ? 30000 : 18000,
    refetchOnWindowFocus: !selected,
    retry: false,
  });
  const info = preparing && q.error ? undefined : q.data;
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
  const collection = nftId === undefined ? null : info!.spec.target;
  const meta = useToken(collection, nftId === undefined ? null : String(nftId));
  const collectionMeta = useToken(collection, null);
  // After delivery the NFT is in someone's wallet. Say whose, so the owner can sell it again.
  const delivered = !!collection && !info?.live && !info?.expired;
  const holder = useQuery({
    queryKey: ["market-v1", "nft-owner", d.chainId, collection, String(nftId)],
    queryFn: () => ctx.pub.readContract({ address: collection!, abi: erc721Abi, functionName: "ownerOf", args: [nftId!] }),
    enabled: delivered,
    staleTime: 60_000,
    retry: false,
  });
  // The index lists every maker. Hide the order book when it would only repeat the price and offer above.
  const book = useBook({ id: String(id) }, "items", false).data?.pages[0]?.items.find(row => row.id === String(id));
  const best = info?.ask[1].orderId;
  const tested = useQuery({
    queryKey: ["market-v1", "use-test", d.chainId, d.market, String(id), String(best)],
    queryFn: () => marketView(d, "test/" + id, () => readUseTest(ctx, id)),
    enabled: !!best && !!info?.live && nftId === undefined && !info.role && !selected,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  if (!selected && throttled(q.error))
    return <IndexedAction id={id} retry={() => q.refetch()} busy={q.isFetching} />;
  if (!info)
    return q.isLoading ? (
      <Loading label="Loading" />
    ) : (
      <NotFound
        title="Action unavailable"
        note={
          <>
            {readMessage(q.error, "Couldn’t load this Action.")}{" "}
            {preparing && <Button variant="text" onClick={() => setSelected(undefined)}>Back</Button>}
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
  const holdLabel = nft ? "Buy now, collect later" : "Buy and hold";
  const useLabel = nft ? "Collect NFT" : role?.name === "Income" ? "Withdraw fees" : role ? "Change fee" : "Use Action";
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
  const choices: Partial<Record<TradeIntent, Selection>> = {};
  if (ready && held) {
    // A listed NFT comes back through Cancel listing.
    if (!emptyIncome && !(nft && own)) choices[nft ? "collect" : "use"] = { kind: "use", title: useLabel };
    choices[own ? "edit" : "list"] = { kind: "ask", title: own ? "Edit price" : "List for sale", order: ownAsk };
  }
  if (canSell) choices.accept = { kind: "sell", title: "Accept offer", maker: bidder, order: bid };
  if (own) choices.cancel = { kind: "cancelAsk", title: "Cancel listing", order: ownAsk };
  if (ready && (!held || spec.supply > 1n || offered))
    choices.offer = { kind: offered ? "replaceBid" : "bid", title: offered ? "Edit offer" : "Make offer", order: ownBid };
  if (offered) choices.cancelOffer = { kind: "cancelBid", title: "Cancel offer", order: ownBid };
  const option = (choice?: Selection, primary = false) => choice && (
    <Button size="medium" variant={primary ? "primary" : "secondary"} onClick={() => choose(choice)}>
      {choice.title}
    </Button>
  );
  const title = nft ? meta.data?.name || "NFT #" + String(nftId) : role?.name || text?.name || actionLabel(action);
  const generic = !nft && !role;
  const listed = live && !!ask.orderId;
  const differentHolder = listed && seller.toLowerCase() !== issuer.toLowerCase();
  const status = !live ? expired ? "Expired" : nft ? "Delivered" : "Used"
    : nft ? (custody ? "" : "Unavailable") : role ? "Market fee" : spec.consumable ? "Single use" : "Reusable";
  // An interface can load after an operation is chosen.
  const callSignature = selected?.signature || signature;
  // Shown once, on review. Anything the app can't match to a verified interface needs it.
  const caution = !generic || !selected || !["buy", "useOnBuy", "use", "bid", "replaceBid"].includes(selected.kind)
    ? undefined
    : !matchingSignature(spec, [callSignature])
      ? text?.name ? "Market can’t confirm that this call matches the description." : "Market can’t confirm what this call does."
      : manual.trim() ? "This uses the function you entered. Market can’t confirm it." : undefined;
  const resumedUnavailable = selected?.draft && (
    !ready || (selected.kind === "bid" ? !choices.offer || offered :
      selected.maker?.toLowerCase() === account?.toLowerCase() ||
      (selected.kind === "useOnBuy" && emptyIncome))
  );
  return (
    <article className={nft ? styles.wrap : styles.wrap + " " + styles.single}>
      <Link className={styles.back} href={back}>
        {back === "/" ? "← Listings" : "← Back"}
      </Link>
      <div className={nft ? styles.layout : styles.content}>
        {nft && (
          <div className={styles.stack}>
            {meta.data?.image ? (
              <TokenMedia natural src={meta.data.image} alt={title} />
            ) : !meta.isLoading && <p>NFT image unavailable</p>}
            <p className={styles.mono}>
              <Link href={"/c/" + spec.target} title={spec.target}><bdi>{collectionMeta.data?.name || "Collection"}</bdi> · {shortAddress(spec.target, 8, 6)}</Link>
              {" · "}#{String(nftId)}
            </p>
          </div>
        )}
        <div className={styles.stack}>
          <div className={styles.intro}>
            {status && (
              <div className={styles.kicker}>
                {status}
                {generic && listed && spec.supply > 1n && " · " + ask.quantity + " available at this price"}
              </div>
            )}
            <h1><bdi>{title}</bdi></h1>
          </div>
          {text && !role && (
            <div className={styles.issuerText}>
              {nft && <strong>Action · <bdi>{text.name}</bdi></strong>}
              {text.description && <p dir="auto">{text.description}</p>}
              <p className={styles.hint}>
                Created by <Link href={"/a/" + issuer}>{shortAddress(issuer, 8, 6)}</Link>
              </p>
            </div>
          )}
          {role && (
            <>
              <p>
                {role.name === "Income"
                  ? "The holder can withdraw Market fees to any address and keeps control of future fees."
                  : "The holder sets the Market fee for new NFT listings. NFTs already in Market keep their original fee, even on resale."}
              </p>
              <dl className={styles.list}>
                {role.name === "Income" && info.availableCredit !== undefined && (
                  <>
                    <dt>Available fees</dt>
                    <dd>{eth(info.availableCredit)}</dd>
                  </>
                )}
                <dt>Current Market fee</dt>
                <dd>{feePercent(role.bps)}</dd>
                <dt>{role.name === "Income" ? "Fee controlled by" : "Fees go to"}</dt>
                <dd>
                  <Link href={"/action/" + role.otherId}>{role.name === "Income" ? "Rate" : "Income"} ↗</Link>
                </dd>
              </dl>
            </>
          )}
          {success && (
            <p role="status" id="trade-success" tabIndex={-1}>
              {success.message}{" "}
              {success.kind === "ask" ? <ShareListing id={id} /> : <>
                <TxLink chainId={d.chainId} hash={success.hash}>View transaction</TxLink>
                {success.receiptId ? <>{" · "}<Link href={"/receipt/" + success.receiptId}>View receipt</Link></>
                  : (success.kind === "cancelBid" || success.kind === "sell") && <>{" · "}<Link href="/account">Withdraw</Link></>}
              </>}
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
                    <span>{generic && listed ? (spec.supply > 1n ? "Buy and use per unit" : "Buy and use") : "Price"}</span>
                    <strong>{listed ? eth(ask.price + (generic ? spec.valuePerUnit : 0n)) : "Unlisted"}</strong>
                  </div>
                  {generic && !!spec.valuePerUnit && (
                    <p className={styles.hint}>
                      {listed && eth(ask.price) + " to buy + "}{eth(spec.valuePerUnit)} to use per unit
                    </p>
                  )}
                  {listed && (!text || differentHolder || role || own) && (
                    <p className={styles.hint}>
                      {seller.toLowerCase() === account?.toLowerCase() ? "Listed by you"
                        : <>Seller · <Link href={"/a/" + seller}>{shortAddress(seller, 8, 6)}</Link></>}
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
                    <dt>Action balance</dt>
                    <dd>{eth(info.availableCredit)}</dd>
                  </>
                )}
                {held && spec.supply > 1n && (
                  <>
                    <dt>You hold</dt>
                    <dd>{String(balance)}</dd>
                  </>
                )}
                {own && spec.supply > 1n && (
                  <>
                    <dt>Your listing</dt>
                    <dd>
                      {String(ownAsk.quantity)} at {eth(ownAsk.price)} each
                    </dd>
                  </>
                )}
                {offered && (
                  <>
                    <dt>Your offer</dt>
                    <dd>
                      {spec.supply > 1n ? String(ownBid.quantity) + " at " + eth(ownBid.price) + " each" : eth(ownBid.price)}
                    </dd>
                  </>
                )}
              </dl>
              {delivered && (
                <p>
                  This NFT has left Market.{" "}
                  {holder.data && (account && isAddressEqual(holder.data, account)
                    ? <Link href={"/sell?nft=" + spec.target + "&id=" + nftId}>Sell this NFT</Link>
                    : <>Owner · <Link href={"/a/" + holder.data}>{shortAddress(holder.data, 8, 6)}</Link></>)}
                  {offered && " Cancel your offer to get its ETH back."}
                </p>
              )}
              {!live && !delivered && (
                <p>
                  {expired
                    ? "Expired units can still be transferred. You can no longer use or trade them here."
                    : "All units have been used."}{" "}
                  {offered && "Cancel your offer to get its ETH back."}
                </p>
              )}
              {live && !callable && (
                <p>Availability could not be verified. Existing orders can still be canceled.</p>
              )}
              {generic && canBuy && tested.data === "fails" && (
                <p role="status">
                  Buy and use currently fails when tested.
                </p>
              )}
              {live && emptyIncome && <p>There are no fees to withdraw yet.</p>}
              {!rehearsal && (
                <>
                  {account && <OpenIntent id={id} choices={own && nft ? { ...choices, collect: choices.cancel } : choices} choose={choose} />}
                  <div id="trade" tabIndex={-1} className={styles.actions}>
                    {canBuy && !emptyIncome && (
                      <Button size="medium" onClick={() => purchase(seller, ask)}>
                        {buyLabel}
                      </Button>
                    )}
                    {option(choices.collect ?? choices.use, true)}
                    {option(choices.offer, !canBuy && !held)}
                    {option(choices.list ?? choices.edit)}
                    {option(choices.accept)}
                    {option(choices.cancel)}
                    {option(choices.cancelOffer)}
                  </div>
                  {(canBuy || held || (!!account && !!surplus)) && (
                    <details className={styles.disclosure}>
                      <summary>More options</summary>
                      <div className={styles.actions}>
                        {canBuy && <Button size="medium" variant="secondary" onClick={() => hold(seller, ask)}>{holdLabel}</Button>}
                        {held && option({ kind: "transfer", title: "Transfer" })}
                        {!!account && !!surplus && option({ kind: "sweepSurplus", title: "Sweep surplus" })}
                      </div>
                    </details>
                  )}
                </>
              )}
            </>
          )}
          {selected && (resumedUnavailable ? (
            <p role="alert">
              This option is no longer available for your wallet.{" "}
              <Button variant="text" onClick={() => setSelected(undefined)}>View options</Button>
            </p>
          ) : (
            <Trade
              draft={selected.draft}
              onDraft={rememberDraft}
              onConnect={() => openConnectModal?.()}
              role={role}
              availableCredit={info.availableCredit}
              ctx={ctx}
              info={info}
              nftId={nftId}
              signature={callSignature}
              caution={caution}
              deliverable={ready}
              selected={selected}
              onBack={() => {
                setResume();
                setSelected(undefined);
                requestAnimationFrame(() => document.getElementById("trade")?.focus());
              }}
              onDone={(message, hash, receiptId) => {
                setSuccess({ message, hash, receiptId, kind: selected.kind });
                setSelected(undefined);
              }}
            />
          ))}
        </div>
      </div>
      {live && !selected && (!book || book.asks.length > 1 || book.bids.length > 1) && (
        <details className={styles.fold} onToggle={(e) => setExpanded(e.currentTarget.open)}>
          <summary>All listings and offers</summary>
          {expanded && (
            <div className={styles.books}>
              <Book
                id={id}
                ctx={ctx}
                side="ask"
                sellable={held}
                choose={!rehearsal && ready && !emptyIncome ? purchase : undefined}
                buyLabel={buyLabel}
                holdLabel={holdLabel}
                hold={!rehearsal && ready ? hold : undefined}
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
            signature={callSignature}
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
                      ? "Declaration does not match. Showing raw arguments." : null}
                </p>
              </>
            )}
          </ActionCall>
        ) : (
          <Invocation spec={spec} signature={nft ? deliverySignature : signature} />
        )}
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
