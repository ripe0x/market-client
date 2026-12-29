"use client";

import { useState } from "react";
import Link from "./MarketLink";
import { useQuery } from "@tanstack/react-query";
import { isAddressEqual, isAddress, zeroAddress, type Address, parseEther, formatEther } from "viem";
import { native } from "@market/protocol";
import { Button, Hero } from "@/components/ui";
import { useMarket } from "./useMarket";
import { amount, hrefFor, short, useActionText, when, type Portfolio } from "./data";
import { isV110, otherMarketAction, releaseManifest } from "@/lib/marketRelease";
import { paidAmount, type PositionFilter } from "./portfolio";
import styles from "./Portfolio.module.css";
import s from "./Market.module.css";

function destination(text: string, owner: Address) {
  const address = text.trim() || owner;
  if (!isAddress(address) || address === zeroAddress) throw new Error("Enter a valid recipient.");
  return address;
}
const message = (e: unknown) => (e instanceof Error ? e.message : "Transaction failed.");

export function Credits({ owner, portfolio, indexedBlock, indexedCredit, filter, onFilter, stale }: {
  owner: Address;
  portfolio?: Portfolio;
  indexedBlock?: string;
  indexedCredit?: string;
  filter?: PositionFilter;
  onFilter: (position: PositionFilter) => void;
  stale: boolean;
}) {
  const { pub, d, account, run, pending } = useMarket();
  const mine = account && isAddressEqual(owner, account);
  const identity = isV110(d) ? releaseManifest(d)?.contracts.Payments : undefined;
  const vault = native.optionalNativeIdentity(identity?.address, identity?.runtimeHash);
  const [mode, setMode] = useState<"withdraw" | "deposit">("withdraw");
  const [recipient, setRecipient] = useState("");
  const [size, setSize] = useState("");
  const [status, setStatus] = useState("");
  const [warning, setWarning] = useState("");
  const query = useQuery({
    queryKey: ["market-v1", "credit", d.chainId, d.market, owner, !!mine, vault?.runtimeHash],
    refetchInterval: 8000,
    queryFn: async () => {
      const current = await native.inspectNativeCredits(pub, d, owner);
      if (vault && !isAddressEqual(vault.address, current.payments))
        throw new Error("This account belongs to a different Payments deployment.");
      const action = !!vault && await native.registeredAction(pub, d, owner, current.blockNumber);
      const earlier = !action && !!vault && current.credit > 0n && !mine &&
        await otherMarketAction(pub, d, owner, current.blockNumber);
      return { ...current, action, earlier };
    },
  });
  const current = query.error ? undefined : query.data;
  const balance = current?.credit;
  const last = portfolio?.lastWithdrawal;
  const release = portfolio && BigInt(portfolio.releaseWei) > 0n;
  const canPay = !!vault && !!balance && !mine && !current?.action
    && !isAddressEqual(owner, vault.address) && !isAddressEqual(owner, d.market);
  async function payOwner() {
    if (!vault || !canPay || !account || !balance) return;
    try {
      setStatus("Checking credit…");
      const tx = await run(
        () => native.planNativeOperation(pub, d, account, {
          kind: "withdrawFor", owner, expectedCredit: balance, payments: vault,
        }),
        "Send credit to this wallet",
      );
      const paid = paidAmount(tx, vault.address, owner, owner);
      setStatus(paid
        ? "Paid " + amount(paid) + " to " + owner + "."
        : "No payout was recorded in this transaction. Check recent activity.");
    } catch (e) {
      setStatus(message(e));
    } finally {
      await query.refetch();
    }
  }
  async function submit() {
    if (!account || !current || balance === undefined || !mine) return;
    try {
      if (size && !/^\d+(?:\.\d{1,18})?$/.test(size))
        throw new Error("Enter an ETH amount with up to 18 decimals.");
      const value = size ? parseEther(size) : mode === "withdraw" ? balance : 0n;
      const to = destination(recipient, account);
      if (value <= 0n || (mode === "withdraw" && value > balance))
        throw new Error("Check your amount and available credit.");
      setStatus("Confirm in your wallet…");
      const tx = await run(
        async () => {
          const plan = await native.planNativeOperation(pub, d, account, { kind: mode, amount: value, recipient: to });
          const redirected = !isAddressEqual(to, account);
          const localAction = redirected && await native.registeredAction(pub, d, to, plan.call.blockNumber);
          const externalAction = redirected && !localAction && await otherMarketAction(pub, d, to, plan.call.blockNumber);
          if (localAction || externalAction) {
            const key = [mode, to, value, localAction].join("/");
            if (warning !== key) {
              setWarning(key);
              if (mode === "deposit" && externalAction)
                throw new Error("This Action belongs to a different Market. Its usual withdrawal won’t reach this deposit." +
                  (vault ? " Anyone can send the balance to the Action, where it can be swept to its surplus recipient." : " This credit may be inaccessible."));
              throw new Error(mode === "withdraw"
                ? "This sends ETH directly to an Action. Anyone can sweep it to the Action’s fixed surplus recipient. It won’t become Market credit. Check the address before continuing."
                : "The Action will own this credit. Its terms control withdrawals. Check that they allow the intended payout before continuing.");
            }
          }
          if (mode === "withdraw" && (value > (plan.credit ?? 0n) || (!size && balance !== plan.credit)))
            throw new Error("Credit changed. Check the latest balance and payouts.");
          return plan;
        },
        mode === "withdraw" ? "Withdraw credit" : "Deposit ETH",
      );
      if (mode === "withdraw" && paidAmount(tx, current.payments, account, to) !== value)
        throw new Error("Could not confirm the withdrawal amount. Check activity before retrying.");
      setStatus((mode === "withdraw" ? "Withdrew " : "Deposited ") + amount(value) + " to " + to + ".");
      setWarning("");
      setSize("");
      setRecipient("");
    } catch (e) {
      setStatus(message(e));
    } finally {
      await query.refetch();
    }
  }
  function stat(key: PositionFilter, label: string, value?: string) {
    return (
      <button type="button" aria-pressed={filter === key} disabled={value === undefined || stale}
        onClick={() => onFilter(key)}>
        <span>{label}</span>
        <strong>{value ?? "—"}</strong>
      </button>
    );
  }
  return (
    <section className={s.info}>
      <div className={styles.summary}>
        <div>
          <h2>Available credit</h2>
          <strong>{balance === undefined ? "—" : amount(balance)}</strong>
        </div>
        {(identity || portfolio) && (
          <>
            {stat("offers", "In offers", portfolio && amount(portfolio.escrowWei))}
            {stat("nfts", "NFTs awaiting delivery", portfolio?.nfts)}
            {stat("actions", "Other live Actions", portfolio?.liveActions)}
          </>
        )}
      </div>
      {portfolio && indexedBlock && current && (
        <p className={styles.note}>
          Credit at block {String(current.blockNumber)} · Offers and holdings at block {indexedBlock}.
          {indexedCredit !== String(current.credit) && " Credit changed. Offers may still show funds already released."}
        </p>
      )}
      {stale && portfolio && <p role="alert">Offer and holding totals may be out of date.</p>}
      {portfolio && (portfolio.nfts !== "0" || portfolio.liveActions !== "0") && (
        <p className={styles.note}>
          Each live Action counts once, regardless of units held. Open it to check availability and NFT custody.
        </p>
      )}
      {portfolio && release && !stale && (
        <p className={styles.note}>
          Ready to release · {amount(portfolio.releaseWei)} of the ETH in offers is on expired or spent Actions.{" "}
          <button type="button" className={s.minor} aria-pressed={filter === "release"} disabled={stale}
            onClick={() => onFilter("release")}>
            {filter === "release" ? "Show all positions" : "Find offers to cancel"}
          </button>
        </p>
      )}
      {last && !stale && (
        <p className={styles.note}>
          Last payout · {amount(last.amount)} to{" "}
          <Link href={"/a/" + last.to}>{short(last.to)}</Link> ·{" "}
          {d.chainId === 31337 ? when(last.timestamp) : (
            <a href={"https://evm.now/tx/" + last.tx + "?chainId=" + d.chainId}>{when(last.timestamp)}</a>
          )}
        </p>
      )}
      {query.error && <p role="alert">{query.error.message}</p>}
      {query.data?.action && (
        <p>This credit follows the Action’s terms. A third party can’t trigger a payout.{" "}
          <Link href={hrefFor(String(BigInt(owner)))}>View Action</Link>
        </p>
      )}
      {canPay && (
        <>
          <p className={styles.note}>
            The full balance goes to {short(owner)}. The amount can change before confirmation.
            {account ? " You pay only gas." : " Connect a wallet to pay the gas."}
          </p>
          {current?.earlier && <p role="alert">This is a 1.0.0 Action. Only 1.1.0 Actions are excluded here. Its surplus recipient can receive this ETH.</p>}
          {account && <Button disabled={pending} onClick={payOwner}>Send credit to this wallet</Button>}
        </>
      )}
      {mine && (
        <>
          <fieldset className={s.fields} disabled={pending} onChangeCapture={() => {
            setWarning("");
            setStatus("");
          }}>
            <label>
              Transaction
              <select
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value === "deposit" ? "deposit" : "withdraw");
                  setSize("");
                  setRecipient("");
                  setStatus("");
                }}
              >
                <option value="withdraw">Withdraw to wallet</option>
                <option value="deposit">Deposit into credit</option>
              </select>
            </label>
            <label>
              Amount (ETH)
              <input
                inputMode="decimal"
                value={size}
                onChange={(e) => setSize(e.target.value)}
                placeholder={mode === "withdraw" && balance !== undefined ? formatEther(balance) : "0"}
              />
            </label>
            <label>
              Recipient
              <input placeholder={owner} value={recipient} onChange={(e) => setRecipient(e.target.value)} />
            </label>
            <Button
              disabled={balance === undefined || (mode === "withdraw" && !balance) || pending}
              onClick={submit}
            >
              {warning ? "Continue to wallet" : mode === "withdraw" ? "Withdraw" : "Deposit"}
            </Button>
          </fieldset>
          <p>
            {mode === "withdraw"
              ? "Leave both fields blank to withdraw all credit to your wallet." +
                (vault ? " Anyone can send the full balance to your wallet. Only you can choose another recipient." : "")
              : "Deposits belong to the recipient and can’t be recalled. Offers are funded separately."}
          </p>
        </>
      )}
      <p role="status">{status}</p>
    </section>
  );
}

export function Claim({
  id,
  transfer = false,
  custom = false,
}: {
  id: bigint;
  transfer?: boolean;
  custom?: boolean;
}) {
  const { pub, d, account, run, pending } = useMarket();
  const [status, setStatus] = useState("");
  const [to, setTo] = useState("");
  const [done, setDone] = useState(false);
  async function submit() {
    if (!account) return;
    try {
      if (transfer && !to.trim()) throw new Error("Enter a recipient for this receipt.");
      const recipient = destination(to, account);
      setStatus("Confirm in your wallet…");
      await run(
        async () => {
          const record = await native.inspectNativeReceipt(pub, d, id, account);
          if (transfer ? !record.balance : record.supply || !isAddressEqual(record.holder, account))
            throw new Error("Receipt ownership changed. Refresh this record.");
          return native.planNativeOperation(
            pub,
            d,
            account,
            transfer
              ? { kind: "transfer", from: account, recipient, quantity: 1n, id }
              : { kind: "claimReceipt", id, recipient },
          );
        },
        transfer ? "Transfer receipt" : "Claim receipt",
      );
      setDone(true);
      setStatus(transfer ? "Transferred." : "Claimed.");
    } catch (e) {
      setStatus(message(e));
    }
  }
  return (
    <div className={s.actions}>
      {custom && (
        <label>
          Recipient{" "}
          <input value={to} placeholder={transfer ? "0x…" : account} onChange={(e) => setTo(e.target.value)} />
        </label>
      )}
      {!done && (
        <Button disabled={pending} onClick={submit}>
          {transfer ? "Transfer receipt" : "Claim receipt"}
        </Button>
      )}
      <span role="status">{status}</span>
    </div>
  );
}

export function Receipt({ id }: { id: bigint }) {
  const { pub, d, account } = useMarket();
  const { data: r, error } = useQuery({
    queryKey: ["market-v1", "receipt", d.chainId, d.market, String(id), account],
    queryFn: () => native.inspectNativeReceipt(pub, d, id, account),
    refetchInterval: 8000,
    retry: false,
  });
  const text = useActionText({ pub, d }, r?.source, r?.blockNumber);
  if (!r) return <p className={s.notice}>{error?.message || "Reading receipt…"}</p>;
  return (
    <>
      <Hero>
        <h1 className={s.title}>Receipt</h1>
      </Hero>
      <section className={s.info}>
        <p>Receipt #{String(id)}</p>
        <p>
          Source <Link href={hrefFor(String(r.source))}>
            {text && <><bdi>{text.name}</bdi> · </>}Action #{String(r.source)}
          </Link>
        </p>
        <p>Holder at use · {r.holder}</p>
        <p>Beneficiary · {r.beneficiary}</p>
        <p>Units used · {String(r.quantity)}</p>
        <p>Result hash · {r.resultHash}</p>
        <p>{r.supply ? "Claimed" : "Unclaimed"} · This record grants no permission to use the Action.</p>
        {account && ((!r.supply && isAddressEqual(r.holder, account)) || !!r.balance) && (
          <Claim id={id} custom transfer={!!r.balance} />
        )}
      </section>
    </>
  );
}
