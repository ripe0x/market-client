"use client";

import { formatUnits, type Address } from "viem";
import { shortAddress, type native } from "@market/protocol";
import Link from "./MarketLink";
import { amount, useToken } from "./data";
import styles from "./Action.module.css";

const shown = 6;
const untraced = "Couldn’t check for ETH transfers.";

function Asset({ move }: { move: native.NativeMove }) {
  const { kind, token, id, symbol, decimals } = move;
  const size = move.amount < 0n ? -move.amount : move.amount;
  const { data } = useToken(kind === "nft" ? token! : null, null);
  if (kind === "eth") return <>{amount(size)}</>;
  if (kind === "balance") return <>{amount(size)} in Market balance</>;
  // Anyone can copy a name or symbol. Always show the address with it.
  if (kind === "tokens") return <>
    {symbol && decimals !== undefined ? formatUnits(size, decimals) + " " + symbol : String(size) + " base units"}
    {" · "}{shortAddress(token!)}
  </>;
  return <>
    {size > 1n && String(size) + " × "}<bdi>{data?.name || "NFT"}</bdi> #{String(id)}
    {" · "}<Link href={"/c/" + token}>{shortAddress(token!)}</Link>
  </>;
}

export function Outcome({ outcome, account }: { outcome?: native.NativeOutcome; account: Address }) {
  if (!outcome) return <p>Couldn’t preview the result.</p>;
  const mine = (m: native.NativeMove) => m.holder.toLowerCase() === account.toLowerCase();
  // What leaves the signer's wallet comes first, then what arrives.
  const moves = [...outcome.moves].sort((a, b) =>
    Number(b.amount < 0n) - Number(a.amount < 0n) || Number(mine(b)) - Number(mine(a)));
  if (!moves.length)
    return <p>{outcome.ethTraced ? "This moves no NFTs, coins or ETH to anyone." : "This moves no NFTs or coins to anyone. " + untraced}</p>;
  return (
    <section aria-label="Expected result">
      <h3>Expected result</h3>
      <dl className={styles.list}>
        {moves.slice(0, shown).map((move, i) => (
          <div className={styles.pair} key={i}>
            <dt title={move.holder}>
              {mine(move) ? move.amount < 0n ? "You send" : "You receive" : shortAddress(move.holder) + " receives"}
            </dt>
            <dd><Asset move={move} /></dd>
          </div>
        ))}
      </dl>
      {!outcome.ethTraced && <p>{untraced}</p>}
      {moves.length > shown && <p>{moves.length - shown} more not shown.</p>}
    </section>
  );
}
