"use client";

import { rehearsal } from "@/lib/mainnet";
import { marketView, sharedViews } from "@/lib/marketView";

import { useState } from "react";
import Link from "./MarketLink";
import { useQuery } from "@tanstack/react-query";
import { isAddressEqual, isAddress, zeroAddress, type Address, parseEther, formatEther } from "viem";
import { native } from "@market/protocol";
import { Button, Hero } from "@/components/ui";
import { readMessage, rpcMessage } from "@/lib/rpcError";
import { useMarket } from "./useMarket";
import { amount, hrefFor, short, useActionText, usePublicSource, useToken, when, type Portfolio } from "./data";
import { isV110, otherMarketAction, releaseManifest } from "@/lib/marketRelease";
import { deliveryNftId } from "./receiptSource";
import { paidAmount, type PositionFilter } from "./portfolio";
import { TxLink } from "./TxLink";
import styles from "./Portfolio.module.css";
import s from "./Market.module.css";

function destination(text: string) {
  const address = text.trim();
  if (!isAddress(address) || address === zeroAddress) throw new Error("Enter a valid recipient.");
  return address;
}
const message = (e: unknown) => rpcMessage(e, "Couldn’t complete this transaction.");

type Vault = ReturnType<typeof native.optionalNativeIdentity>;

/** Withdraw from or deposit into the connected wallet's balance. Amount and recipient start filled in. */
function useFunds({ mode, balance, payments, vault, refetch }: {
  mode: "withdraw" | "deposit"; balance?: bigint; payments?: Address; vault: Vault; refetch: () => Promise<unknown>;
}) {
  const { pub, d, account, run, pending } = useMarket();
  const [typedSize, setSize] = useState<string>();
  const [typedRecipient, setRecipient] = useState<string>();
  const [status, setStatus] = useState("");
  const [warning, setWarning] = useState("");
  const size = typedSize ?? (mode === "withdraw" && balance ? formatEther(balance) : "");
  const recipient = typedRecipient ?? account ?? "";
  function reset() {
    setWarning("");
    setSize(undefined);
    setRecipient(undefined);
    setStatus("");
  }
  async function submit() {
    if (!account || balance === undefined) return;
    let reviewKey = "";
    try {
      if (!/^\d+(?:\.\d{1,18})?$/.test(size.trim()))
        throw new Error("Enter an ETH amount with up to 18 decimals.");
      const value = parseEther(size.trim());
      const to = destination(recipient);
      if (value <= 0n) throw new Error("Enter an amount above zero.");
      if (mode === "withdraw" && value > balance) throw new Error("Your balance is " + amount(balance) + ".");
      setStatus("Checking…");
      const tx = await run(
        async () => {
          const plan = await native.planNativeOperation(pub, d, account, { kind: mode, amount: value, recipient: to });
          if (mode === "withdraw" && (value > (plan.credit ?? 0n) || (typedSize === undefined && balance !== plan.credit)))
            throw new Error("Your balance changed. Check it and try again.");
          if (!isAddressEqual(to, account)) {
            const local = await native.registeredAction(pub, d, to, plan.call.blockNumber);
            const external = !local && await otherMarketAction(pub, d, to, plan.call.blockNumber);
            const key = [mode, to, value, local, external].join("/");
            if (warning !== key) {
              reviewKey = key;
              const review = (mode === "withdraw" ? "Withdraw " : "Deposit ") + amount(value) + " to " + to + ". ";
              if (mode === "deposit" && external)
                throw new Error(review + "This Action belongs to a different Market. Its usual withdrawal won’t reach this deposit." +
                  (vault ? " Anyone can send the balance to the Action, where it can be swept to its surplus recipient." : " This balance may be inaccessible."));
              if (local || external)
                throw new Error(review + (mode === "withdraw"
                  ? "Anyone can sweep this ETH to the Action’s fixed surplus recipient. It won’t become a Market balance."
                  : "The Action will own this balance. Check that its terms allow the intended payout."));
              throw new Error(review + (mode === "withdraw"
                ? "Check the full address. This payment can’t be recalled."
                : "Only this recipient can withdraw it. Check the full address."));
            }
          }
          setStatus("Confirm in your wallet");
          return plan;
        },
        mode === "withdraw" ? "Withdraw balance" : "Deposit ETH",
      );
      if (mode === "withdraw" && (!payments || paidAmount(tx, payments, account, to) !== value))
        throw new Error("Couldn’t confirm the withdrawal amount. Check History before trying again.");
      reset();
      setStatus((mode === "withdraw" ? "Withdrew " : "Deposited ") + amount(value) + " to " +
        (isAddressEqual(to, account) ? "your " + (mode === "withdraw" ? "wallet" : "balance") : to) + ".");
    } catch (e) {
      setWarning(reviewKey);
      setStatus(message(e));
    } finally {
      await refetch();
    }
  }
  const edit = (set: (value: string) => void) => (value: string) => {
    set(value);
    setWarning("");
    setStatus("");
  };
  return { size, recipient, setSize: edit(setSize), setRecipient: edit(setRecipient), status, warning, submit, reset, pending };
}

function FundsForm({ funds, mode, disabled }: { funds: ReturnType<typeof useFunds>; mode: "withdraw" | "deposit"; disabled: boolean }) {
  const { account } = useMarket();
  const redirected = funds.recipient.trim().toLowerCase() !== account?.toLowerCase();
  const verb = mode === "withdraw" ? "Withdraw" : "Deposit";
  return (
    <>
      <fieldset className={s.fields} disabled={funds.pending}>
        <label>
          Amount (ETH)
          <input inputMode="decimal" value={funds.size} placeholder="0.00" onChange={(e) => funds.setSize(e.target.value)} />
        </label>
        <label>
          {mode === "withdraw" ? "Send to" : "Add to the balance of"}
          <input spellCheck={false} value={funds.recipient} onChange={(e) => funds.setRecipient(e.target.value)} />
        </label>
        <Button disabled={disabled || funds.pending} onClick={funds.submit}>
          {funds.warning ? "Continue to wallet" : redirected ? "Review" : verb}
        </Button>
      </fieldset>
      <p role="status">{funds.status}</p>
    </>
  );
}

/** Adds ETH to a balance. Offers never need this, so it sits with the other advanced tools. */
export function Deposit({ owner }: { owner: Address }) {
  const { pub, d } = useMarket();
  const vault = useVault(d);
  const query = useBalance(owner);
  const funds = useFunds({ mode: "deposit", balance: query.data?.credit, payments: query.data?.payments, vault, refetch: query.refetch });
  return pub && (
    <details className={s.info}>
      <summary>Add ETH to a balance</summary>
      <p>The recipient can withdraw it. You can’t take it back. Offers don’t use your balance.</p>
      <FundsForm funds={funds} mode="deposit" disabled={query.data === undefined} />
    </details>
  );
}

function useVault(d: native.NativeDeployment) {
  const identity = isV110(d) ? releaseManifest(d)?.contracts.Payments : undefined;
  return native.optionalNativeIdentity(identity?.address, identity?.runtimeHash);
}

function useBalance(owner: Address) {
  const { pub, d, account } = useMarket();
  const mine = !!account && isAddressEqual(owner, account);
  const vault = useVault(d);
  return useQuery({
    queryKey: ["market-v1", "credit", d.chainId, d.market, owner, mine, vault?.runtimeHash],
    refetchInterval: 8000,
    queryFn: () => marketView(d, "credit/" + owner, async () => {
      const current = await native.inspectNativeCredits(pub, d, owner);
      if (vault && !isAddressEqual(vault.address, current.payments))
        throw new Error("This account belongs to a different Payments deployment.");
      const action = !!vault && await native.registeredAction(pub, d, owner, current.blockNumber);
      const earlier = !action && !!vault && current.credit > 0n && !mine &&
        await otherMarketAction(pub, d, owner, current.blockNumber);
      return { ...current, action, earlier };
    }),
  });
}

export function Credits({ owner, portfolio, indexedCredit, filter, onFilter, stale }: {
  owner: Address;
  portfolio?: Portfolio;
  indexedCredit?: string;
  filter?: PositionFilter;
  onFilter: (position: PositionFilter) => void;
  stale: boolean;
}) {
  const { pub, d, account, run, pending } = useMarket();
  const mine = account && isAddressEqual(owner, account);
  const vault = useVault(d);
  const [options, setOptions] = useState(false);
  const [paid, setPaid] = useState("");
  const query = useBalance(owner);
  const current = query.error ? undefined : query.data;
  const balance = current?.credit;
  const funds = useFunds({ mode: "withdraw", balance, payments: current?.payments, vault, refetch: query.refetch });
  const busy = pending || funds.pending;
  const status = paid || funds.status;
  const last = portfolio?.lastWithdrawal;
  const creditChanged = current && indexedCredit !== undefined && indexedCredit !== String(current.credit);
  const release = portfolio && BigInt(portfolio.releaseWei) > 0n;
  const empty = !stale && !creditChanged && !release && !filter && !options && !status &&
    balance === 0n && !Number(portfolio?.escrowWei) && !Number(portfolio?.nfts);
  const canPay = !!vault && !!balance && !mine && !current?.action
    && !isAddressEqual(owner, vault.address) && !isAddressEqual(owner, d.market);
  async function payOwner() {
    if (!vault || !canPay || !account || !balance) return;
    try {
      setPaid("Checking…");
      const tx = await run(
        () => native.planNativeOperation(pub, d, account, {
          kind: "withdrawFor", owner, expectedCredit: balance, payments: vault,
        }),
        "Pay out balance",
      );
      const sent = paidAmount(tx, vault.address, owner, owner);
      setPaid(sent
        ? "Paid " + amount(sent) + " to " + owner + "."
        : "Couldn’t confirm the payout. Check Activity before trying again.");
    } catch (e) {
      setPaid(message(e));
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
    <section className={s.info + " " + styles.funds}>
      {!empty && (
        <div className={styles.summary}>
          {(!!balance || options || stale || balance === undefined) && <div>
            <h2>Balance</h2>
            <strong>{balance === undefined ? query.error ? "—" : "Loading…" : amount(balance)}</strong>
          </div>}
          {portfolio && (
            <>
              {portfolio.escrowWei !== "0" && stat("offers", "In offers", amount(portfolio.escrowWei))}
              {portfolio.nfts !== "0" && stat("nfts", "NFTs in Market", portfolio.nfts)}
            </>
          )}
        </div>
      )}
      {mine && !options && !!balance && (
        <Button className={styles.withdraw} disabled={busy} onClick={funds.submit}>
          Withdraw {amount(balance)} to my wallet
        </Button>
      )}
      {/* An index outage is reported once, below. */}
      {!stale && creditChanged && <p role="alert" className={styles.note}>Offers and holdings below may be out of date.</p>}
      {portfolio && release && !stale && (
        <p className={styles.note}>
          {amount(portfolio.releaseWei)} of your offers can’t fill. Cancel them to get the ETH back.{" "}
          <button type="button" className={s.minor} aria-pressed={filter === "release"} disabled={stale}
            onClick={() => onFilter("release")}>
            {filter === "release" ? "Show all" : "Show these offers"}
          </button>
        </p>
      )}
      {last && (options || !!status) && !stale && !creditChanged && (
        <p className={styles.note}>
          Last withdrawal · {amount(last.amount)} to{" "}
          <Link href={"/a/" + last.to}>{short(last.to)}</Link> ·{" "}
          <TxLink chainId={d.chainId} hash={last.tx}>{when(last.timestamp)}</TxLink>
        </p>
      )}
      {query.error && <p role="alert">{readMessage(query.error, "Couldn’t check this balance.")}</p>}
      {query.data?.action && (
        <p>This belongs to an Action. Only its holder can withdraw it.{" "}
          <Link href={hrefFor(String(BigInt(owner)))}>View Action</Link>
        </p>
      )}
      {canPay && (
        <>
          <p className={styles.note}>
            Sends the full balance to {short(owner)}.
            {!rehearsal && (account ? " You pay only gas." : " Connect a wallet to pay the gas.")}
          </p>
          {current?.earlier && <p role="alert">This is a 1.0.0 Action. Its surplus recipient can receive this ETH.</p>}
          {account && <Button disabled={busy} onClick={payOwner}>Pay out balance</Button>}
        </>
      )}
      {mine && (!!balance || options) && (
        <div className={styles.options}>
          <button type="button" className={s.minor} aria-expanded={options} disabled={busy} onClick={() => {
            funds.reset();
            setOptions(!options);
          }}>
            Withdraw another amount or to another wallet
          </button>
          {options && <FundsForm funds={funds} mode="withdraw" disabled={!balance} />}
        </div>
      )}
      {!options && <p role="status">{status}</p>}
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
      const recipient = destination(to.trim() || account);
      setStatus("Confirm in your wallet");
      await run(
        async () => {
          const record = await native.inspectNativeReceipt(pub, d, id, account);
          if (transfer ? !record.balance : record.supply || !isAddressEqual(record.holder, account))
            throw new Error("This receipt changed. Refresh the page.");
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
      {custom && !done && (
        <label className={styles.recipient}>
          {transfer ? "Recipient" : "Recipient (defaults to your wallet)"}
          <input disabled={pending} value={to} placeholder={transfer ? "0x…" : account} onChange={(e) => {
            setTo(e.target.value);
            setStatus("");
          }} />
          {to.trim() && <span>Send the collectible to {to.trim()}</span>}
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

function CopyFact({ label, value, href }: { label: string; value: string; href?: string }) {
  const [status, setStatus] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("Copied");
    } catch {
      setStatus("Select the value to copy it manually.");
    }
  }
  return (
    <div className={styles.fact}>
      {href ? <Link href={href}>{label} #{value}</Link> : <span>{label} · {value}</span>}
      <button className={s.minor} type="button" aria-label={"Copy " + label} onClick={copy}>Copy</button>
      {status && <span aria-live="polite">{status}</span>}
    </div>
  );
}

export function Receipt({ id }: { id: bigint }) {
  const { pub, d, account } = useMarket();
  const { data: r, error } = useQuery({
    queryKey: ["market-v1", "receipt", d.chainId, d.market, String(id), account],
    queryFn: () => marketView(d, "receipt/" + id + (account ? "?account=" + account : ""),
      () => native.inspectNativeReceipt(pub, d, id, account)),
    refetchInterval: 8000,
    retry: false,
  });
  const text = useActionText({ pub, d }, r?.source, r?.blockNumber);
  const shared = usePublicSource({ pub, d }, r?.source);
  const source = useQuery({
    queryKey: ["receipt-source", d.chainId, d.market, d.runtimeHash, r?.source.toString()],
    enabled: !!r && !sharedViews(d),
    staleTime: Infinity,
    retry: 1,
    queryFn: async () => {
      if (!r) throw new Error("Unknown receipt.");
      const address = await native.knownAction(pub, d, r.source, r.blockNumber);
      const spec = await pub.readContract({
        address, abi: native.nativeActionAbi, functionName: "spec", blockNumber: r.blockNumber,
      });
      const nftId = deliveryNftId(d, spec);
      return nftId === undefined ? null : { collection: spec.target, id: String(nftId) };
    },
  });
  const nft = sharedViews(d) ? shared?.nft : source.data;
  const collection = useToken(nft?.collection ?? null, null);
  if (!r) return <p className={s.notice}>{error ? readMessage(error, "Couldn’t load this receipt.") : "Loading…"}</p>;

  const claimed = r.supply > 0n;
  const canClaim = !claimed && account && isAddressEqual(account, r.holder);
  const owns = !!r.balance;
  const actionHref = hrefFor(String(r.source));
  const title = nft
    ? (collection.data?.name || "NFT") + " #" + nft.id
    : text?.name || "Action " + short(native.actionAddress(r.source));
  const who = (a: Address) => account && isAddressEqual(a, account) ? "you" : short(a);
  const spent = r.quantity > 1n ? String(r.quantity) : undefined;
  return (
    <>
      <Hero>
        <h1 className={s.title}>Receipt</h1>
      </Hero>
      <section className={s.info}>
        <h2 className={styles.source}><Link href={actionHref}><bdi>{title}</bdi></Link></h2>
        {spent && <p>{spent} units used</p>}
        <p>Used by <Link href={"/a/" + r.holder}>{who(r.holder)}</Link>
          {!isAddressEqual(r.beneficiary, zeroAddress) && !isAddressEqual(r.beneficiary, r.holder) &&
            <> for <Link href={"/a/" + r.beneficiary}>{who(r.beneficiary)}</Link></>}</p>
        {error && <p role="alert">Couldn’t refresh this receipt.</p>}
        <p>
          {claimed
            ? owns ? "You own this collectible receipt." : "Claimed."
            : canClaim ? "Claim an optional collectible receipt. It doesn’t include another use." : "Not claimed."}
        </p>
        {!error && account && (canClaim || owns) && (
          <Claim key={String(claimed) + account} id={id} custom transfer={owns} />
        )}
        <details className={styles.details}>
          <summary>Technical details</summary>
          <CopyFact label="Market" value={d.market} />
          <CopyFact label="Receipt ID" value={String(id)} />
          <CopyFact label="Action" href={actionHref} value={String(r.source)} />
          {nft && <CopyFact label="Collection" value={nft.collection} />}
          <CopyFact label="Holder at use" value={r.holder} />
          <CopyFact label="Beneficiary" value={r.beneficiary} />
          <CopyFact label="Result hash" value={r.resultHash} />
        </details>
      </section>
    </>
  );
}
