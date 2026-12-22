"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { isAddressEqual, isAddress, zeroAddress, type Address, parseEther, formatEther } from "viem";
import { native } from "@market/protocol";
import { Button, Hero } from "@/components/ui";
import { useMarket } from "./useMarket";
import { amount, hrefFor, useActionText } from "./data";
import s from "./Market.module.css";

function destination(text: string, owner: Address) {
  const address = text.trim() || owner;
  if (!isAddress(address) || address === zeroAddress) throw new Error("Enter a valid recipient.");
  return address;
}
const message = (e: unknown) => (e instanceof Error ? e.message : "Transaction failed.");

export function Credits({ owner }: { owner: Address }) {
  const { pub, d, account, run, pending } = useMarket();
  const mine = account && isAddressEqual(owner, account);
  const [mode, setMode] = useState<"withdraw" | "deposit">("withdraw");
  const [recipient, setRecipient] = useState("");
  const [size, setSize] = useState("");
  const [status, setStatus] = useState("");
  const query = useQuery({
    queryKey: ["market-v1", "credit", d.chainId, d.market, owner],
    refetchInterval: 8000,
    queryFn: () => native.inspectNativeCredits(pub, d, owner),
  });
  const balance = query.data?.credit;
  async function submit() {
    if (!account || balance === undefined || !mine) return;
    try {
      if (size && !/^\d+(?:\.\d{1,18})?$/.test(size))
        throw new Error("Enter an ETH amount with up to 18 decimals.");
      const value = size ? parseEther(size) : mode === "withdraw" ? balance : 0n;
      const to = destination(recipient, account);
      if (value <= 0n || (mode === "withdraw" && value > balance))
        throw new Error("Check your amount and available credit.");
      setStatus("Confirm in your wallet…");
      await run(
        () => native.planNativeOperation(pub, d, account, { kind: mode, amount: value, recipient: to }),
        mode === "withdraw" ? "Withdraw credit" : "Deposit ETH",
      );
      setStatus((mode === "withdraw" ? "Withdrew " : "Deposited ") + amount(value) + " to " + to + ".");
      setSize("");
      setRecipient("");
      await query.refetch();
    } catch (e) {
      setStatus(message(e));
    }
  }
  return (
    <section className={s.info}>
      <h2>Available credit</h2>
      <div className={s.figure}>{balance === undefined ? "—" : amount(balance)}</div>
      {query.error && <p role="alert">{query.error.message}</p>}
      {mine && (
        <>
          <fieldset className={s.fields} disabled={pending}>
            <label>
              Transaction
              <select
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value === "deposit" ? "deposit" : "withdraw");
                  setSize("");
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
              {mode === "withdraw" ? "Withdraw" : "Deposit"}
            </Button>
          </fieldset>
          <p>
            {mode === "withdraw"
              ? "Defaults to all available credit sent to your wallet."
              : "Deposits credit the recipient. Orders are funded separately."}
          </p>
          <p role="status">{status}</p>
        </>
      )}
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
        <p>Holder at execution · {r.holder}</p>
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
