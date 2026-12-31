"use client";

import { native } from "@market/protocol";
import { getAddress, isAddressEqual, zeroAddress, type Address } from "viem";
import { useAccount } from "wagmi";
import { releaseManifest } from "@/lib/marketRelease";
import { actionLabel, amount, hrefFor, receiptStart, short, useToken, when, type useBook } from "./data";
import { accountOutcomes, activityLabel, groupActivity, saleAmounts, type Activity, type Entry, type Sale } from "./portfolio";
import Link, { useDeployment } from "./MarketLink";
import styles from "./History.module.css";
import s from "./Market.module.css";

function Account({ address }: { address: Address }) {
  return <Link title={address} href={"/a/" + address}>{short(address)}</Link>;
}

function Parties({ row }: { row: Activity }) {
  return (
    <>
      {row.kind === "Created" && "Creator "}
      {(row.kind === "AskSet" || row.kind === "Traded") && "Seller "}
      {row.from !== zeroAddress && <Account address={row.from} />}
      {row.to !== zeroAddress && !isAddressEqual(row.from, row.to) && (
        <>{row.from !== zeroAddress && " → "}<Account address={row.to} /></>
      )}
    </>
  );
}

const verbs: Record<string, string> = {
  Created: "created", AskSet: "listed", AskRemoved: "canceled the listing for", BidSet: "made an offer for",
  BidCanceled: "canceled an offer for", Executed: "used", ReceiptClaimed: "claimed",
};
// "0x1018…C59F listed Settle Machine #33 for 0.001 ETH". On the item's own page the name is dropped.
function Line({ row, name, viewer }: { row: Activity; name?: string; viewer?: Address }) {
  const { kind, quantity } = row;
  const transfer = kind.startsWith("Transfer");
  const minted = transfer && isAddressEqual(row.from, zeroAddress), burned = transfer && isAddressEqual(row.to, zeroAddress);
  const actor = minted ? row.to : isAddressEqual(row.from, zeroAddress) ? row.to : row.from;
  const plain = minted ? "received" : burned ? "used" : transfer ? "sent" : verbs[kind] ?? activityLabel(row).toLowerCase();
  // Using an NFT's Action delivers the NFT.
  const verb = plain === "used" && row.collection ? "collected" : plain;
  const many = BigInt(quantity) > 1n;
  const total = BigInt(row.amount);
  const each = many && total % BigInt(quantity) === 0n;
  const subject = name ?? (/ for$/.test(verb) ? "this" : "");
  return (
    <>
      {viewer && isAddressEqual(actor, viewer) ? "You" : <Account address={actor} />} {verb}{" "}
      {many && quantity + (subject ? " × " : " ")}
      {subject && <Link href={hrefFor(row.id)}><bdi>{subject}</bdi></Link>}
      {(kind === "AskSet" || kind === "BidSet") &&
        (kind === "BidSet" ? " at " : " for ") + amount(each ? total / BigInt(quantity) : total) + (each ? " each" : many ? " total" : "")}
      {kind === "BidCanceled" && total > 0n && " · " + amount(total) + " returned"}
      {transfer && !minted && !burned && <> to <Account address={row.to} /></>}
    </>
  );
}

function creditsFor(sale: Sale, viewer?: Address) {
  const { trade, credits } = sale;
  if (viewer && credits?.some(c => isAddressEqual(c.to, viewer))) return viewer;
  return trade.from;
}

function SaleLine({ sale, name, owner, viewer, income }: {
  sale: Sale; name: string; owner?: Address; viewer?: Address; income?: Address;
}) {
  const { trade } = sale;
  const subject = owner ?? viewer;
  const verb = subject && isAddressEqual(subject, trade.from) ? "Sold"
    : subject && isAddressEqual(subject, trade.to) ? "Bought" : "Sale ·";
  const recipient = creditsFor(sale, subject);
  const payout = saleAmounts(sale, recipient, income);
  return (
    <div className={styles.outcome}>
      <Link href={hrefFor(trade.id)}>
        {verb} {trade.quantity !== "1" && trade.quantity + " × "}<bdi>{name}</bdi> for {amount(trade.amount)}
      </Link>
      {payout && (
        <p>
          {viewer && isAddressEqual(recipient, viewer) ? "You" : <Account address={recipient} />} received {amount(payout.total)}
          {payout.royalty && isAddressEqual(payout.royalty.to, recipient) &&
            ", including " + amount(payout.royalty.amount) + " royalty"}
        </p>
      )}
    </div>
  );
}

function Breakdown({ sale, income }: { sale: Sale; income?: Address }) {
  const { trade } = sale;
  const payout = saleAmounts(sale, trade.from, income);
  return (
    <p>
      <Parties row={trade} /> · Price {amount(trade.amount)}
      {trade.net != null && <> · {amount(trade.net)} to <Account address={trade.from} /></>}
      {payout?.payouts.map((c, i) => (
        <span key={i}>
          {" · "}{c === payout.fee ? "Market fee" : c === payout.royalty ? "Royalty" : "Policy payout"}{" "}
          {amount(c.amount)} to <Account address={c.to} />
        </span>
      ))}
    </p>
  );
}

function Log({ row }: { row: Activity }) {
  return (
    <div className={styles.log}>
      <code>{row.kind}</code>
      <span>
        <Parties row={row} />
        {row.id !== "0" && <> · <Link href={hrefFor(row.id)}>#{row.id}</Link></>}
      </span>
      <span>
        {row.quantity !== "0" && "Quantity " + row.quantity}
        {row.quantity !== "0" && row.amount !== "0" && " · "}
        {(row.amount !== "0" || row.kind === "Withdrawn" || row.kind === "Credited") && amount(row.amount)}
      </span>
    </div>
  );
}

function ActivityEntry({ entry, owner, viewer, income, chainId, detail }: {
  entry: Entry; owner?: Address; viewer?: Address; income?: Address; chainId: number; detail: boolean;
}) {
  const { rows, id } = entry;
  const { rows: visible, sales } = accountOutcomes(entry, owner);
  const first = rows[0]!;
  const action = visible.find(r => r.id === id) ?? sales[0]?.trade ?? rows.find(r => r.id === id) ?? first;
  const token = useToken(action.collection ?? null, action.tokenId ?? null);
  const name = action.collection
    ? token.data?.name || "NFT #" + action.tokenId + " · " + short(action.collection)
    : action.name || (BigInt(id) >= receiptStart ? "Receipt #…" + id.slice(-8) :
      id !== "0" ? actionLabel(native.actionAddress(BigInt(id))) : "");
  return (
    <article className={styles.entry}>
      <div>
        {sales.map((sale, i) => (
          <SaleLine key={i} sale={sale} name={name} owner={owner} viewer={viewer} income={income} />
        ))}
        {!sales.length && id !== "0" && <Line row={action} name={detail ? undefined : name} viewer={viewer} />}
        {id === "0" && visible.map((row, i) => (
          <div key={i} className={styles.outcome}>
            {activityLabel(row)} · {amount(row.amount)}
            <p><Parties row={row} /></p>
          </div>
        ))}
      </div>
      <time>{when(first.timestamp)}</time>
      <details>
        <summary>Details</summary>
        {sales.map((sale, i) => <Breakdown key={i} sale={sale} income={income} />)}
        <p>
          Transaction{" "}
          {chainId === 1 || chainId === 11155111
            ? <a href={"https://evm.now/tx/" + first.tx + "?chainId=" + chainId}>{first.tx}</a>
            : first.tx}
        </p>
        {rows.map((row, i) => <Log row={row} key={i} />)}
      </details>
    </article>
  );
}

export function History({ pages, owner, id }: {
  pages: NonNullable<ReturnType<typeof useBook>["data"]>["pages"]; owner?: Address; id?: string;
}) {
  const { address } = useAccount();
  const d = useDeployment();
  const page = pages[0];
  if (!page) return null;
  const income = d && releaseManifest(d)?.contracts.Income.address;
  const entries = groupActivity(pages.flatMap(p => p.activity), page.market,
    pages.every(p => p.activityComplete === true), owner, id);
  if (!entries.length) return <p className={id ? styles.note : s.notice}>No activity yet.</p>;
  return (
    <div className={id ? styles.embedded : undefined}>
      {entries.map(entry => (
        <ActivityEntry key={entry.rows[0]!.tx + ":" + entry.id} detail={!!id}
          entry={entry} owner={owner} viewer={address} income={income ? getAddress(income) : undefined}
          chainId={page.chainId} />
      ))}
    </div>
  );
}
