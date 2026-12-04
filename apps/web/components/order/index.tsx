import Link from "next/link";
import { ago, shortAddress } from "@market/protocol";
import { Address, Button, KeyValueRows, PriceFigure, ProgressBar } from "@/components/ui";
import { cx } from "@/lib/cx";
import { EXPLORER } from "@/lib/deployment";
import type { Tag as TagT } from "@/lib/orderModel";
import styles from "./Order.module.css";

/*
 * The design pass's shared shells (§3.8). Each renders one idea the same way everywhere: a page
 * panel, a row and a card answer what it is, what it is to you, the figure, what you can do, then
 * terms and history.
 */

/** Relation tag. The fill is the weight: signal (waiting for you), white (yours), white outline
 * (open to you), grey outline (not open). */
export function Tag({ tag }: { tag: TagT }) {
  return <span className={cx(styles.tag, styles[tag.weight])}>{tag.text}</span>;
}

/** Relation tag and one fact. */
export function StatusLine({ tag, fact }: { tag: TagT; fact?: React.ReactNode }) {
  return (
    <div className={styles.status}>
      <Tag tag={tag} />
      {fact && <span className={styles.fact}>{fact}</span>}
    </div>
  );
}

/** A fact that blocks or changes the next step: label and one sentence between hairlines. */
export function Notice({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={styles.notice} role="note">
      <span className={styles.noticeLabel}>{label}</span>
      <span>{children}</span>
    </div>
  );
}

/** Number, unit and how it moves. page 64, panel 28, row 22. */
export function Figure({
  wei,
  text,
  round = "down",
  size = "panel",
  unit = "ETH",
  move,
  progress,
}: {
  wei?: bigint;
  text?: string;
  round?: "up" | "down";
  size?: "page" | "panel" | "row";
  unit?: string | null;
  /** "Falling to 0.80 by Sat 14:00", "Once", "Per use". */
  move?: string | null;
  /** Share of the movement done, 0 to 1; drawn as a 2px bar. */
  progress?: number;
}) {
  return (
    <div className={styles.figure}>
      <PriceFigure wei={wei} text={text} round={round} unit={unit} size={size === "page" ? "lg" : size === "panel" ? "panel" : "md"} />
      {move && (
        <div className={styles.move}>
          {progress !== undefined && <ProgressBar value={progress} />}
          <span>{move}</span>
        </div>
      )}
    </div>
  );
}

export type BarAction = { label: string; href?: string; onClick?: () => void; disabled?: boolean };

const act = (a: BarAction, variant: "primary" | "secondary" | "text", size: "desktop" | "medium" | "inline") =>
  a.href ? (
    <Button href={a.href} variant={variant} size={size} block={variant !== "text"}>
      {a.label}
    </Button>
  ) : (
    <Button onClick={a.onClick} disabled={a.disabled} variant={variant} size={size} block={variant !== "text"}>
      {a.label}
    </Button>
  );

/** One primary (64), at most one secondary (48 outline), the rest under More, one fact below.
 * A disabled primary always comes with a fact that says why (e.g. a buy the wallet can't cover). */
export function ActionBar({
  primary,
  secondary,
  more = [],
  quiet,
  fact,
}: {
  primary?: BarAction;
  secondary?: BarAction;
  more?: BarAction[];
  /** A quiet text row under the bar ("Buy the Actions token for 1.43 ETH"). */
  quiet?: BarAction;
  fact?: React.ReactNode;
}) {
  return (
    <div className={styles.bar}>
      {primary && act(primary, "primary", "desktop")}
      {(secondary || more.length > 0) && (
        <div className={styles.barRow}>
          {secondary && act(secondary, "secondary", "medium")}
          {more.length > 0 && <More items={more} />}
        </div>
      )}
      {quiet && <div className={styles.quiet}>{act(quiet, "text", "inline")}</div>}
      {fact && <div className={styles.barFact}>{fact}</div>}
    </div>
  );
}

/** ··· menu, native <details> so it works without script and closes with the page. */
export function More({ items }: { items: BarAction[] }) {
  return (
    <details className={styles.more}>
      <summary className={styles.moreBtn} aria-label="More actions" data-interactive>
        ···
      </summary>
      <div className={styles.menu}>
        {items.map((a) =>
          a.href ? (
            <Link key={a.label} href={a.href} className={styles.menuItem}>
              {a.label}
            </Link>
          ) : (
            <button key={a.label} type="button" className={styles.menuItem} onClick={a.onClick} disabled={a.disabled}>
              {a.label}
            </button>
          ),
        )}
      </div>
    </details>
  );
}

/** The tab: kind and order address, owner. Alone, it stands for an Actions token anywhere. Label
 * and value pairs share one type: muted label, ink value, each value a link. */
export function ActionsTokenTab({
  noun,
  address,
  owner,
  yours,
  ownerLabel = "Owner",
  flush,
}: {
  noun: string;
  address: string;
  /** Owner address, or null when unknown. */
  owner?: string | null;
  /** The viewer owns it: "you" in the signal. */
  yours?: boolean;
  ownerLabel?: string;
  /** No side padding, so it aligns with the text above it outside a frame. */
  flush?: boolean;
}) {
  return (
    <div className={cx(styles.tab, yours && styles.tabYours, flush && styles.tabFlush)}>
      <span>
        {noun} <Link href={`/o/${address}`}>{shortAddress(address)}</Link>
      </span>
      {owner !== undefined && (
        <span className={styles.tabOwner}>
          {ownerLabel}{" "}
          {yours ? <b>you</b> : owner ? <Address value={owner} account className={styles.tabValue} /> : <b>—</b>}
        </span>
      )}
    </div>
  );
}

/** Wraps whatever an order holds. Dashed while it is being composed and does not exist yet. */
export function OrderFrame({
  noun,
  address,
  owner,
  yours,
  draft,
  children,
}: {
  noun: string;
  address?: string;
  owner?: string | null;
  yours?: boolean;
  draft?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cx(styles.frame, yours && styles.frameYours, draft && styles.frameDraft)}>
      {address ? (
        <ActionsTokenTab noun={noun} address={address} owner={owner} yours={yours} />
      ) : (
        <div className={cx(styles.tab, styles.tabDraft)}>
          <span>New {noun.toLowerCase()}</span>
          <span className={styles.tabOwner}>
            Owner <b>you</b>
          </span>
        </div>
      )}
      <div className={styles.frameBody}>{children}</div>
    </div>
  );
}

/** One row for every order in every table: identity, relation, figure, fact, one action. */
export function OrderRow({
  identity,
  sub,
  href,
  tag,
  where,
  figure,
  fact,
  action,
  waiting,
}: {
  identity: React.ReactNode;
  sub?: React.ReactNode;
  href?: string;
  tag: TagT;
  where?: React.ReactNode;
  figure?: React.ReactNode;
  fact?: React.ReactNode;
  action?: BarAction;
  /** In the Waiting group, row actions are white-outlined; elsewhere they are text. */
  waiting?: boolean;
}) {
  return (
    <div className={styles.row} data-order-row>
      <div className={styles.rowId}>
        {href ? <Link href={href}>{identity}</Link> : identity}
        {sub && <div className={styles.rowSub}>{sub}</div>}
      </div>
      <div className={styles.rowRel}>
        <Tag tag={tag} />
        {where && <span className={styles.fact}>{where}</span>}
      </div>
      <div className={styles.rowFig}>
        {figure ?? <span className={styles.fact}>—</span>}
        {fact && <div className={styles.rowSub}>{fact}</div>}
      </div>
      <div className={styles.rowAct}>{action && act(action, waiting ? "secondary" : "text", "inline")}</div>
    </div>
  );
}

export type TimelineEvent = { kind: string; detail?: React.ReactNode; time: number; tx?: string; href?: string };

/** Past-tense event, parties, amount, time since (linked to the transaction). Same on NFT, order and ledger pages. */
export function Timeline({ events, now }: { events: TimelineEvent[]; now: bigint }) {
  return (
    <div className={styles.timeline}>
      {events.map((e, i) => (
        <div key={`${e.tx ?? ""}-${e.kind}-${i}`} className={styles.event}>
          <b>{e.href ? <Link href={e.href}>{e.kind}</Link> : e.kind}</b>
          <span className={styles.fact}>{e.detail}</span>
          {EXPLORER && e.tx ? (
            <a className={styles.fact} href={`${EXPLORER}/tx/${e.tx}`} target="_blank" rel="noreferrer" title={new Date(e.time * 1000).toLocaleString()}>
              {ago(e.time, now)}
            </a>
          ) : (
            <span className={styles.fact} title={new Date(e.time * 1000).toLocaleString()}>{ago(e.time, now)}</span>
          )}
        </div>
      ))}
    </div>
  );
}

/** Fixed keys in the spec's order; keys with no value are left out. */
export function Terms({ keys, values }: { keys: readonly string[]; values: Partial<Record<string, React.ReactNode>> }) {
  const rows = keys.filter((k) => values[k] !== undefined && values[k] !== null).map((k) => ({ key: k, value: values[k] }));
  return <KeyValueRows rows={rows} className={styles.terms} />;
}

/** Section head above terms, offers or history. */
export function Head({ label, aside }: { label: string; aside?: React.ReactNode }) {
  return (
    <div className={styles.head}>
      <span className="label">{label}</span>
      {aside && <span className={styles.fact}>{aside}</span>}
    </div>
  );
}

export { ActionsTokenArt } from "./ActionsTokenArt";
