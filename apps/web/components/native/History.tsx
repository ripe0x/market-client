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
      {row.kind === "Created" && "Issuer "}
      {(row.kind === "AskSet" || row.kind === "Traded") && "Holder "}
      {row.from !== zeroAddress && <Account address={row.from} />}
      {row.to !== zeroAddress && !isAddressEqual(row.from, row.to) && (
        <>{row.from !== zeroAddress && " → "}<Account address={row.to} /></>
      )}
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
          {amount(payout.total)} credited to{" "}
          {viewer && isAddressEqual(recipient, viewer) ? "you" : <Account address={recipient} />}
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
      <Parties row={trade} /> · Gross sale {amount(trade.amount)}
      {trade.net != null && <> · Proceeds {amount(trade.net)} to <Account address={trade.from} /></>}
      {payout?.payouts.map((c, i) => (
        <span key={i}>
          {" · "}{c === payout.fee ? "NFT fee" : c === payout.royalty ? "Royalty" : "Policy payout"}{" "}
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

function ActivityEntry({ entry, owner, viewer, income, helper, chainId }: {
  entry: Entry; owner?: Address; viewer?: Address; income?: Address; helper?: Address; chainId: number;
}) {
  const { rows, id } = entry;
  const { rows: visible, sales } = accountOutcomes(entry, owner);
  const first = rows[0]!;
  const action = visible.find(r => r.id === id) ?? sales[0]?.trade ?? rows.find(r => r.id === id) ?? first;
  const token = useToken(action.collection ?? null, action.tokenId ?? null);
  const name = action.collection
    ? token.data?.name || "NFT #" + action.tokenId + " · " + short(action.collection)
    : action.name || (BigInt(id) >= receiptStart ? "Receipt #" + id :
      id !== "0" ? actionLabel(native.actionAddress(BigInt(id))) : "");
  const listing = sales[0]?.trade ?? visible.find(r => r.kind === "AskSet");
  const issuer = action.issuer ?? rows.find(r => r.kind === "Created")?.from;
  const differentIssuer = listing && issuer && !isAddressEqual(issuer, listing.from) &&
    !(helper && isAddressEqual(issuer, helper));
  return (
    <article className={styles.entry}>
      <div>
        {sales.map((sale, i) => (
          <SaleLine key={i} sale={sale} name={name} owner={owner} viewer={viewer} income={income} />
        ))}
        {!sales.length && id !== "0" && (
          <>
            <Link href={hrefFor(id)}>{activityLabel(action)} · <bdi>{name}</bdi></Link>
            <p>
              <Parties row={action} />
              {action.quantity !== "0" && " · Quantity " + action.quantity}
              {(action.kind === "AskSet" || action.kind === "BidSet") && " · Total " + amount(action.amount)}
              {action.kind === "BidCanceled" && " · Released " + amount(action.amount)}
            </p>
          </>
        )}
        {id === "0" && visible.map((row, i) => (
          <div key={i} className={styles.outcome}>
            {activityLabel(row)} · {amount(row.amount)}
            <p><Parties row={row} /></p>
          </div>
        ))}
        {differentIssuer && (
          <p>
            Issuer <Account address={issuer} /> · Holder <Account address={listing.from} />.{" "}
            An issuer can list new units for another holder. The holder may not have set the price.
          </p>
        )}
      </div>
      <time>{when(first.timestamp)}</time>
      <details>
        <summary>Details · {rows.length} {rows.length === 1 ? "event" : "events"}</summary>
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
  const count = entries.reduce((sum, entry) => sum + entry.rows.length, 0);
  const transactions = new Set(entries.map(entry => entry.rows[0]!.tx)).size;
  return (
    <>
      <p className={s.notice}>
        {!count ? "No activity yet." :
          `Showing ${count} ${count === 1 ? "event" : "events"} across ${transactions} ${transactions === 1 ? "transaction" : "transactions"}.`}
      </p>
      {entries.map(entry => (
        <ActivityEntry key={entry.rows[0]!.tx + ":" + entry.id}
          entry={entry} owner={owner} viewer={address} income={income ? getAddress(income) : undefined}
          helper={d?.nftListings?.address} chainId={page.chainId} />
      ))}
    </>
  );
}
