import Link from "next/link";
import { isAddress, type Address as Addr } from "viem";
import { eth, pct, until, when, isFixed, type ApiOrder } from "@market/protocol";
import {
  TokenMedia,
  PriceFigure,
  PriceScheduleChart,
  KeyValueRows,
  type KeyValueRow,
  Button,
  Address,
} from "@/components/ui";
import { scheduleOf, priceNow, moveWords, buyMaxPrice, isClosed, deadlineOf } from "@/lib/orderDisplay";
import { EXPLORER } from "@/lib/deployment";
import { verb } from "@/lib/words";
import styles from "./TokenDetail.module.css";

export type TokenOffer = { price: bigint; desc: string; expires: string };
export type HistoryEvent = {
  kind: "Minted" | "Listed" | "Sold" | "Actions token sold" | "Claimed" | "Returned" | "Transferred";
  from: Addr;
  to: Addr;
  price?: bigint;
  time: number;
  tx: `0x${string}`;
  /** The Market order this event created (a listing), whose Actions token the row can show. */
  order?: Addr;
};

export type ActionsTokenCard = {
  name: string | null;
  image: string | null;
  attributes: { trait_type: string; value: string }[];
};

export type TokenDetailProps = {
  nft: Addr;
  tokenId: string;
  collectionName: string | null;
  /** The NFT's own name from its metadata; the title falls back to its id. */
  tokenName?: string | null;
  now: bigint;
  /** Active listing, or null when the token is not listed. */
  order?: ApiOrder | null;
  mediaSrc?: string | null;
  royaltyBps?: number | null;
  /** Token-scoped offers to list under the price. */
  offers?: TokenOffer[];
  /** Bottom "More from <collection>" grid. */
  moreFrom?: ApiOrder[];
  moreFromMedia?: (o: ApiOrder) => string | null | undefined;
  totalListed?: number;
  /** Current on-chain holder of the token, shown when it is not listed. */
  holder?: Addr | null;
  /** Ownership history, newest first; undefined while loading. */
  history?: HistoryEvent[];
  historyError?: boolean;
  /** Override the Buy/Make offer CTAs (the lead injects the live-quoted buy button). */
  cta?: React.ReactNode;
  /** Show the "You pay at most…" note; hide it when the listing isn't buyable. */
  payNote?: boolean;
  /** The Actions token of the order holding this NFT, as its on-chain tokenURI describes it. */
  actionsToken?: ActionsTokenCard | null;
  /** What it is to you: the order's tab and status line, drawn under the title (§3.3). */
  status?: React.ReactNode;
};

export function TokenDetail(props: TokenDetailProps) {
  const { nft, tokenId, collectionName, tokenName, now, order, holder, history, historyError, mediaSrc, royaltyBps, offers, moreFrom, moreFromMedia, totalListed, cta, payNote = true, actionsToken, status } =
    props;
  const royaltyText = royaltyBps ? pct(royaltyBps) : "None";
  const offerHref = `/c/${nft}/${tokenId}/offer`;

  const listed = order && !isClosed(order) && order.status !== "sold" && order.status !== "cancelled" && order.status !== "not_for_sale";
  // Bought without claiming, or taken off sale: the listing order still holds the NFT (D516).
  const held = !!order && !isClosed(order) && order.status === "not_for_sale";
  const s = order ? scheduleOf(order) : null;
  const changing = s ? !isFixed(s) : false;

  const metaRows: KeyValueRow[] = [];
  if (listed) metaRows.push({ key: "Owner", value: <Address value={order.owner} account /> });
  else if (holder) metaRows.push({ key: "Owner", value: <Address value={holder} account /> });
  metaRows.push({ key: "Royalty", value: royaltyText });
  if (listed || held)
    metaRows.push({
      key: "Held in",
      value: (
        <>
          Listing <Address value={order.address} explorer={EXPLORER} />
        </>
      ),
    });
  if (listed)
    metaRows.push({ key: "Expires", value: until(deadlineOf(order), now) });
  metaRows.push({
    key: "Contract and NFT",
    value: "",
    detail: (
      <>
        <div>Contract {nft}</div>
        <div>NFT #{tokenId}</div>
      </>
    ),
  });

  return (
    <div className={styles.layout}>
      <div className={styles.media}>
        <div className={styles.mediaInner}>
          <TokenMedia src={mediaSrc} alt={`${collectionName ?? "NFT"} #${tokenId}`} />
        </div>
      </div>

      <div className={styles.panel}>
        <div className={styles.collection}>{collectionName ?? "Collection"}</div>
        <div className={styles.title}>{tokenName || `#${tokenId}`}</div>
        {status}

        {listed && order && s ? (
          <>
            <div className={styles.priceLabel}>Price</div>
            <div className={styles.price}>
              <PriceFigure wei={priceNow(order, now)} round="up" size="lg" />
            </div>

            {changing && (
              <div className={styles.changeBlock}>
                <div className={styles.changeHead}>
                  <span>{moveWords(s, now).verb} to {eth(s.endPrice)} ETH</span>
                  <span className={styles.muted}>by {when(s.endTime, now)}</span>
                </div>
                <PriceScheduleChart schedule={s} now={now} width={424} height={48} />
                <div className={styles.changeFoot}>Then stays at {eth(s.endPrice)} ETH.</div>
              </div>
            )}

            <div className={styles.cta}>
              {cta ?? (
                <>
                  <Button size="desktop" block>
                    {verb.buy(buyMaxPrice(s, now))}
                  </Button>
                  <Button href={offerHref} variant="secondary" size="medium" block>
                    Make offer
                  </Button>
                </>
              )}
            </div>
            {payNote && (
              <div className={styles.note}>
                You pay at most {eth(buyMaxPrice(s, now), "up")} ETH, plus network gas.
              </div>
            )}
          </>
        ) : (
          <div className={styles.unlisted}>
            {!status && <div className={styles.unlistedLabel}>{held ? "Not for sale" : "Not listed"}</div>}
            <div className={styles.cta}>
              {cta ?? (
                <Button href={offerHref} variant="secondary" size="medium" block>
                  Make offer
                </Button>
              )}
            </div>
          </div>
        )}

        {offers && offers.length > 0 && (
          <>
            <div className={styles.offersHead}>
              <span className="label">Offers</span>
              <span className={`label ${styles.muted}`}>{offers.length} active</span>
            </div>
            <div className={styles.offers}>
              {offers.map((o, i) => (
                <div key={i} className={styles.offerRow}>
                  <span>
                    <b>{eth(o.price)}</b> <span className={styles.unit}>ETH</span>
                  </span>
                  <span className={styles.muted}>{o.desc}</span>
                  <span className={styles.muted}>{o.expires}</span>
                </div>
              ))}
            </div>
          </>
        )}

        {(!!history?.length || historyError) && (
          <>
            <div className={styles.offersHead}>
              <span className="label">History</span>
            </div>
            <div className={styles.offers}>
              {historyError && <div className={styles.offerRow}>History unavailable.</div>}
              {history?.map((h) => (
                <div key={`${h.tx}-${h.kind}-${h.to}`} className={styles.offerRow}>
                  <b>{h.order ? <Link href={`/o/${h.order}`}>{h.kind}</Link> : h.kind}</b>
                  <span className={styles.muted}>
                    {h.price !== undefined && <>{eth(h.price)} ETH · </>}
                    {h.kind !== "Minted" && <><Address value={h.from} account /> → </>}
                    {h.order && h.to.toLowerCase() === h.order.toLowerCase() ? (
                      <Link href={`/o/${h.order}`}><Address value={h.to} /></Link>
                    ) : (
                      <Address value={h.to} account />
                    )}
                  </span>
                  {EXPLORER ? (
                    <a className={styles.muted} href={`${EXPLORER}/tx/${h.tx}`} target="_blank" rel="noreferrer">
                      {when(h.time, now)} ↗
                    </a>
                  ) : (
                    <span className={styles.muted}>{when(h.time, now)}</span>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {actionsToken && (
          <>
            <div className={styles.offersHead}>
              <span className="label">Listing's Actions token</span>
            </div>
            {actionsToken.image && <img className={styles.actionsCard} src={actionsToken.image} alt={actionsToken.name ?? "Actions token"} />}
            <KeyValueRows
              className={styles.meta}
              rows={[
                ...(actionsToken.name ? [{ key: "Name", value: actionsToken.name }] : []),
                ...actionsToken.attributes.map((a) => ({
                  key: a.trait_type.charAt(0).toUpperCase() + a.trait_type.slice(1),
                  value: isAddress(a.value) ? <Address value={a.value} explorer={EXPLORER} /> : a.value,
                })),
              ]}
            />
          </>
        )}

        <KeyValueRows rows={metaRows} className={styles.meta} />
      </div>

      {moreFrom && moreFrom.length > 0 && (
        <div className={styles.more}>
          <div className={styles.moreHead}>
            <span className="label">More from {collectionName ?? "collection"}</span>
            {totalListed !== undefined && <span className={styles.muted}>{totalListed} listed</span>}
          </div>
          <div className={styles.moreGrid}>
            {moreFrom.map((o) => (
              <Link key={o.address} href={`/c/${o.nft}/${o.tokenId}`} className={styles.moreCard}>
                <TokenMedia src={moreFromMedia?.(o)} alt="" />
                <div className={styles.moreMeta}>
                  <span className={styles.unit}>#{o.tokenId}</span>
                  <span>
                    <b>{eth(priceNow(o, now), "up")}</b> <span className={styles.unit}>ETH</span>
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
