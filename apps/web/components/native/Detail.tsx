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
  const [asksOpen, setAsksOpen] = useState(false);
  const [bidsOpen, setBidsOpen] = useState(false);
  const [quantity, setQuantity] = useState<{ order: bigint; units: bigint }>();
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
  const book = useBook({ id: String(id) }, "items", selected ? false : 18000).data?.pages[0]?.items.find(row => row.id === String(id));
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
  const callSignature = selected?.signature || signature;
  const count = generic && canBuy && quantity?.order === ask.orderId && quantity.units <= ask.quantity
    ? quantity.units : 1n;
  // Sepolia Gallery.sol uses CanaryPrint.paint. Pin both the contract and its
  // runtime for display only. Trade review still relies on the verified ABI.
  const canvas = d.chainId === 11155111 &&
    isAddressEqual(spec.target, "0x7c063a4B62339634D95A5b09C85CB12AF8B265Ff") &&
    spec.targetHash === "0x9b5d7eecc1d495ee83af130f1e931f57b2e30b25051a26606a5ee5ee0e6fc849";
  const displaySignature = callSignature || (canvas ? "function paint(uint256 rgb) payable" : "");
  const fn = declaration(matchingSignature(spec, [nft ? deliverySignature : displaySignature]) ?? "");
  const useLimit = spec.maxUnits === 1n ? "1 unit" : "Up to " + spec.maxUnits + " units";
  const call = fn ? fn.name + "(" + fn.inputs.map(input => input.name || input.type).join(", ") + ")" : undefined;
  const status = !live ? expired ? "Expired" : nft ? "Delivered" : "Used"
    : nft && !custody ? "Unavailable" : role ? "Market fee" : undefined;
  const showSeller = listed && generic && !isAddressEqual(seller, issuer);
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
    <article className={styles.wrap + " " + styles.listing}>
      <Link className={styles.back} href={back}>
        {back === "/" ? "← Listings" : "← Back"}
      </Link>
      <div className={styles.layout}>
        <div className={styles.art}>
          {nft ? meta.data?.image ? (
            <TokenMedia natural src={meta.data.image} alt={title} />
          ) : !meta.isLoading && <p>NFT image unavailable</p> : <Artwork natural id={id} />}
        </div>
        <div className={styles.stack}>
          <div className={styles.intro}>
            {nft ? (
              <Link className={styles.mono} href={"/c/" + spec.target} title={spec.target}>
                <bdi>{collectionMeta.data?.name || "Collection"}</bdi> ↗
              </Link>
            ) : generic && (
              <span className={styles.mono}>Created by <Link href={"/a/" + issuer}>{shortAddress(issuer, 4, 4)} ↗</Link></span>
            )}
            {status && <div className={styles.kicker}>{status}</div>}
            <h1><bdi>{title}</bdi></h1>
          </div>
          {generic && text?.description && (
            <div className={styles.issuerText}><p dir="auto">{text.description}</p></div>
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
                <div className={styles.quote}>
                  <div>
                    <span>{generic && spec.supply > 1n ? "Price per unit" : "Price"}</span>
                    <strong>{listed ? eth(ask.price) : "Unlisted"}</strong>
                  </div>
                  {generic && canBuy && ask.quantity > 1n && (
                    <div className={styles.quantity}>
                      <button aria-label="Decrease quantity" disabled={count === 1n} onClick={() => setQuantity({ order: ask.orderId, units: count - 1n })}>−</button>
                      <output aria-label="Quantity">{String(count)}</output>
                      <button aria-label="Increase quantity" disabled={count >= ask.quantity} onClick={() => setQuantity({ order: ask.orderId, units: count + 1n })}>+</button>
                    </div>
                  )}
                </div>
              )}
              <dl className={styles.list}>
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
              {showSeller && (
                <p className={styles.hint}>Seller · <Link href={"/a/" + seller}>{own ? "you" : shortAddress(seller, 4, 4)}</Link></p>
              )}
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
                      <Button size="medium" onClick={() => generic
                        ? choose({ kind: "buy", title: holdLabel, maker: seller, order: ask, initialQuantity: count })
                        : purchase(seller, ask)}>
                        {generic ? count === 1n ? "Buy unit" : "Buy " + count + " units · " + eth(count * ask.price) : buyLabel}
                      </Button>
                    )}
                    {option(choices.collect ?? choices.use, true)}
                    {option(choices.offer, !canBuy && !held)}
                    {option(choices.list ?? choices.edit)}
                    {option(choices.accept)}
                    {option(choices.cancel)}
                    {option(choices.cancelOffer)}
                  </div>
                  {generic && canBuy && (
                    <div className={styles.immediate}>
                      {count <= spec.maxUnits ? (
                        <button aria-label="Buy and use" onClick={() => choose({
                          kind: "useOnBuy", title: buyLabel, maker: seller, order: ask, initialQuantity: count,
                        })}>
                          Buy and use · {eth(count * (ask.price + spec.valuePerUnit))}
                        </button>
                      ) : <span>{useLimit} per use</span>}
                    </div>
                  )}
                  {((!generic && canBuy) || held || (!!account && !!surplus)) && (
                    <details className={styles.disclosure}>
                      <summary>More options</summary>
                      <div className={styles.actions}>
                        {!generic && canBuy && <Button size="medium" variant="secondary" onClick={() => hold(seller, ask)}>{holdLabel}</Button>}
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
                setQuantity(undefined);
                setSelected(undefined);
              }}
            />
          ))}
          {!selected && (
            <div className={styles.ledger}>
              <details open>
                <summary><Mark icon="layers" />Action<span>{nft ? "NFT transfer" : "Contract call"}</span></summary>
                <dl className={styles.facts}>
                  <dt>Call</dt><dd>{call ?? "Unknown function"}{call && generic && manual.trim() && " (entered)"}</dd>
                  <dt>Supply</dt><dd>{String(supply)} {supply === 1n ? "unit" : "units"}</dd>
                  <dt>Use</dt><dd>{spec.consumable ? "Single use" : "Reusable"}</dd>
                  {generic && listed && spec.supply > 1n && <><dt>At this price</dt><dd>{String(ask.quantity)} available</dd></>}
                  {spec.maxUnits < supply && <><dt>Per use</dt><dd>{useLimit}</dd></>}
                  {!!spec.valuePerUnit && <><dt>Use cost</dt><dd>{eth(spec.valuePerUnit)} per unit</dd></>}
                  <dt>Expiry</dt><dd>{spec.deadline ? <Deadline deadline={spec.deadline} offset={info.clockOffset} /> : "None"}</dd>
                  {nft && live && <><dt>Custody</dt><dd>{custody ? "Verified" : "Unconfirmed"}</dd></>}
                </dl>
              </details>
              {live && (!book || book.asks.length > 1) && (
                <details onToggle={e => setAsksOpen(e.currentTarget.open)}>
                  <summary><Mark icon="people" />Sellers<span>{book?.asks.length}</span></summary>
                  {asksOpen && <Book id={id} ctx={ctx} side="ask" sellable={held}
                    choose={!rehearsal && ready && !emptyIncome ? purchase : undefined}
                    buyLabel={buyLabel} holdLabel={holdLabel}
                    hold={!rehearsal && ready ? hold : undefined} />}
                </details>
              )}
              {live && !!bid.orderId && (
                <details onToggle={e => setBidsOpen(e.currentTarget.open)}>
                  <summary><Mark icon="tag" />Highest offer<span>{eth(bid.price)}{spec.supply > 1n && " each"}</span></summary>
                  {bidsOpen && <Book id={id} ctx={ctx} side="bid" sellable={held}
                    choose={account && ready ? accept : undefined} />}
                </details>
              )}
              <details onToggle={e => setHistoryOpen(e.currentTarget.open)}>
                <summary><Mark icon="clock" />Activity</summary>
                {historyOpen && (
                  <div className={styles.stack}>
                    {listed && !showSeller && <p className={styles.hint}>Listed by <Link href={"/a/" + seller}>{own ? "you" : shortAddress(seller, 4, 4)}</Link>
                    </p>}
                    <Browse section="detail" id={String(id)} />
                  </div>
                )}
              </details>
            </div>
          )}
          <details className={styles.technical}>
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
              {nft && <><dt>NFT ID</dt><dd>{String(nftId)}</dd></>}
              {nft && text && <><dt>Action name</dt><dd>{text.name}</dd><dt>Description</dt><dd>{text.description}</dd></>}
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
        </div>
      </div>
    </article>
  );
}

function Mark({ icon }: { icon: "layers" | "people" | "tag" | "clock" }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
      {icon === "layers" && <path d="m12 3 10 5-10 5L2 8z M2 13l10 5 10-5 M2 17l10 5 10-5" />}
      {icon === "people" && <><circle cx="8" cy="8" r="4" /><path d="M1 20a7 6 0 0 1 14 0M15 4a4 4 0 0 1 0 8M17 14a6 6 0 0 1 5 6" /></>}
      {icon === "tag" && <><path d="M2 14 13 3h8v8L10 22Z" /><circle cx="16.5" cy="7.5" r="1" /></>}
      {icon === "clock" && <><circle cx="12" cy="12" r="9.5" /><path d="M12 6v6l4 2" /></>}
    </svg>
  );
}
