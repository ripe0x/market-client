"use client";

import { rehearsal } from "@/lib/mainnet";
import { marketView, sharedViews } from "@/lib/marketView";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "./MarketLink";
import { useQuery } from "@tanstack/react-query";
import { isAddressEqual, isAddress, zeroAddress, type Address, parseEther, formatEther } from "viem";
import { native } from "@market/protocol";
import { Button, Hero } from "@/components/ui";
import { readMessage, rpcMessage } from "@/lib/rpcError";
import { useMarket } from "./useMarket";
import { amount, hrefFor, short, useActionText, usePublicSource, useToken, when, type Portfolio } from "./data";
import { isV110, marketPath, otherMarketAction, releaseManifest } from "@/lib/marketRelease";
import { deliveryNftId } from "./receiptSource";
import { paidAmount, type PositionFilter } from "./portfolio";
import styles from "./Portfolio.module.css";
import s from "./Market.module.css";

function destination(text: string, owner: Address) {
  const address = text.trim() || owner;
  if (!isAddress(address) || address === zeroAddress) throw new Error("Enter a valid recipient.");
  return address;
}
const message = (e: unknown) => rpcMessage(e, "Couldn’t complete this transaction.");

function WalletLookup({ d }: { d: native.NativeDeployment }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [wallet, setWallet] = useState("");
  const [invalid, setInvalid] = useState(false);
  return (
    <div className={styles.options}>
      <button type="button" className={s.minor} aria-expanded={open} onClick={() => setOpen(!open)}>
        Look up another wallet
      </button>
      {open && (
        <form className={s.fields} onSubmit={(event) => {
          event.preventDefault();
          const address = wallet.trim();
          if (!isAddress(address) || address === zeroAddress) return setInvalid(true);
          router.push(marketPath(d, "/a/" + address));
        }}>
          <label>
            Wallet address
            <input placeholder="0x…" value={wallet} aria-invalid={invalid} onChange={(event) => {
              setWallet(event.target.value);
              setInvalid(false);
            }} />
          </label>
          <Button variant="secondary" type="submit">View wallet</Button>
          {invalid && <span role="alert">Enter a valid wallet address.</span>}
        </form>
      )}
    </div>
  );
}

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
  const [options, setOptions] = useState(false);
  const [mode, setMode] = useState<"withdraw" | "deposit">("withdraw");
  const [recipient, setRecipient] = useState("");
  const [size, setSize] = useState("");
  const [status, setStatus] = useState("");
  const [warning, setWarning] = useState("");
  const query = useQuery({
    queryKey: ["market-v1", "credit", d.chainId, d.market, owner, !!mine, vault?.runtimeHash],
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
  const current = query.error ? undefined : query.data;
  const balance = current?.credit;
  const last = portfolio?.lastWithdrawal;
  const creditChanged = current && indexedCredit !== undefined && indexedCredit !== String(current.credit);
  const release = portfolio && BigInt(portfolio.releaseWei) > 0n;
  const empty = !stale && !creditChanged && !release && !filter && !options && !status &&
    balance === 0n && !Number(portfolio?.escrowWei) && !Number(portfolio?.nfts);
  const canPay = !!vault && !!balance && !mine && !current?.action
    && !isAddressEqual(owner, vault.address) && !isAddressEqual(owner, d.market);
  function clearFields() {
    setWarning("");
    setSize("");
    setRecipient("");
    setStatus("");
  }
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
    let reviewKey = "";
    try {
      if (size && !/^\d+(?:\.\d{1,18})?$/.test(size))
        throw new Error("Enter an ETH amount with up to 18 decimals.");
      const value = size ? parseEther(size) : mode === "withdraw" ? balance : 0n;
      const to = destination(recipient, account);
      if (value <= 0n || (mode === "withdraw" && value > balance))
        throw new Error("Check your amount and available credit.");
      setStatus("Checking credit…");
      const tx = await run(
        async () => {
          const plan = await native.planNativeOperation(pub, d, account, { kind: mode, amount: value, recipient: to });
          if (mode === "withdraw" && (value > (plan.credit ?? 0n) || (!size && balance !== plan.credit)))
            throw new Error("Credit changed. Check the latest balance and payouts.");
          if (recipient.trim()) {
            const redirected = !isAddressEqual(to, account);
            const local = redirected && await native.registeredAction(pub, d, to, plan.call.blockNumber);
            const external = redirected && !local && await otherMarketAction(pub, d, to, plan.call.blockNumber);
            const key = [mode, to, value, local, external].join("/");
            if (warning !== key) {
              reviewKey = key;
              const review = (mode === "withdraw" ? "Withdraw " : "Deposit ") + amount(value) + " to " + to + ". ";
              if (mode === "deposit" && external)
                throw new Error(review + "This Action belongs to a different Market. Its usual withdrawal won’t reach this deposit." +
                  (vault ? " Anyone can send the balance to the Action, where it can be swept to its surplus recipient." : " This credit may be inaccessible."));
              if (local || external)
                throw new Error(review + (mode === "withdraw"
                  ? "Anyone can sweep this ETH to the Action’s fixed surplus recipient. It won’t become Market credit."
                  : "The Action will own this credit. Check that its terms allow the intended payout."));
              throw new Error(review + (mode === "withdraw"
                ? "Check the full address. This payment can’t be recalled."
                : "Only this recipient can direct the credit. Check the full address."));
            }
          }
          setStatus("Confirm in your wallet…");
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
      setWarning(reviewKey);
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
    <section className={s.info + " " + styles.funds}>
      {!empty && (
        <div className={styles.summary}>
          {(!!balance || options || stale || balance === undefined) && <div>
            <h2>Available credit</h2>
            <strong>{balance === undefined ? "—" : amount(balance)}</strong>
          </div>}
          {(identity || portfolio) && (
            <>
              {portfolio && portfolio.escrowWei !== "0" && stat("offers", "In offers", amount(portfolio.escrowWei))}
              {portfolio && portfolio.nfts !== "0" && stat("nfts", "NFTs in custody", portfolio.nfts)}
            </>
          )}
        </div>
      )}
      {mine && !options && !!balance && (
        <Button className={styles.withdraw} disabled={pending} onClick={submit}>
          Withdraw {amount(balance)} to my wallet
        </Button>
      )}
      {current && (stale || creditChanged) && (
        <p className={styles.note}>
          Credit at block {String(current.blockNumber)}
          {portfolio && indexedBlock && " · Offers and holdings at block " + indexedBlock}
          {creditChanged && " · Credit changed. Indexed payouts and offers may be out of date."}
        </p>
      )}
      {stale && portfolio && <p role="alert">Offer and holding totals may be out of date.</p>}
      {portfolio && release && !stale && (
        <p className={styles.note}>
          Ready to release · {amount(portfolio.releaseWei)} of the ETH in offers is on expired or spent Actions.{" "}
          <button type="button" className={s.minor} aria-pressed={filter === "release"} disabled={stale}
            onClick={() => onFilter("release")}>
            {filter === "release" ? "Show all positions" : "Find offers to cancel"}
          </button>
        </p>
      )}
      {last && (options || !!status) && (
        <p className={styles.note}>
          {(stale || creditChanged) ? "Last indexed payout" : "Last payout"} · {amount(last.amount)} to{" "}
          <Link href={"/a/" + last.to}>{short(last.to)}</Link> ·{" "}
          {d.chainId === 31337 ? when(last.timestamp) : (
            <a href={"https://evm.now/tx/" + last.tx + "?chainId=" + d.chainId}>{when(last.timestamp)}</a>
          )}
        </p>
      )}
      {query.error && <p role="alert">{readMessage(query.error, "Couldn’t check credit.")}</p>}
      {query.data?.action && (
        <p>This credit follows the Action’s terms. A third party can’t trigger a payout.{" "}
          <Link href={hrefFor(String(BigInt(owner)))}>View Action</Link>
        </p>
      )}
      {canPay && (
        <>
          <p className={styles.note}>
            The full balance goes to {short(owner)}. The amount can change before confirmation.
            {!rehearsal && (account ? " You pay only gas." : " Connect a wallet to pay the gas.")}
          </p>
          {current?.earlier && <p role="alert">This is a 1.0.0 Action. Only 1.1.0 Actions are excluded here. Its surplus recipient can receive this ETH.</p>}
          {account && <Button disabled={pending} onClick={payOwner}>Send credit to this wallet</Button>}
        </>
      )}
      {mine && (
        <div className={styles.options}>
          <button type="button" className={s.minor} aria-expanded={options} disabled={pending} onClick={() => {
            setMode("withdraw");
            clearFields();
            setOptions(!options);
          }}>
            Withdrawal options and deposits
          </button>
          {options && (
            <>
              <fieldset className={s.fields} disabled={pending} onChangeCapture={() => {
                setWarning("");
                setStatus("");
              }}>
                <label>
                  Transaction
                  <select value={mode} onChange={(e) => {
                    setMode(e.target.value === "deposit" ? "deposit" : "withdraw");
                    clearFields();
                  }}>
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
                {warning && <span className={styles.review} role="status">{status}</span>}
                <Button disabled={balance === undefined || (mode === "withdraw" && !balance) || pending} onClick={submit}>
                  {warning ? "Continue to wallet" : recipient.trim()
                    ? mode === "withdraw" ? "Review withdrawal" : "Review deposit"
                    : mode === "withdraw" ? "Withdraw" : "Deposit"}
                </Button>
              </fieldset>
              <p>
                {mode === "withdraw"
                  ? "An empty amount withdraws all credit. An empty recipient sends it to your wallet." +
                    (vault ? " Anyone can send the full balance to your wallet. Only you can choose another recipient." : "")
                  : "Deposits belong to the recipient and can’t be recalled. Offers are funded separately."}
              </p>
            </>
          )}
        </div>
      )}
      {!warning && <p role="status">{status}</p>}
      <WalletLookup d={d} />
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
  if (!r) return <p className={s.notice}>{error ? readMessage(error, "Couldn’t load this receipt.") : "Reading receipt…"}</p>;

  const claimed = r.supply > 0n;
  const canClaim = !claimed && account && isAddressEqual(account, r.holder);
  const owns = !!r.balance;
  const actionHref = hrefFor(String(r.source));
  const title = nft
    ? (collection.data?.name || "NFT") + " #" + nft.id
    : text?.name || "Action " + short(native.actionAddress(r.source));
  const beneficiary = account && isAddressEqual(account, r.beneficiary)
    ? "Your wallet" : short(r.beneficiary);
  return (
    <>
      <Hero>
        <h1 className={s.title}>Receipt</h1>
      </Hero>
      <section className={s.info}>
        <h2 className={styles.source}><Link href={actionHref}><bdi>{title}</bdi></Link></h2>
        {nft && <p>NFT delivery · <Link href={"/c/" + nft.collection}>{short(nft.collection)}</Link></p>}
        {!nft && text?.name && <p>Named by the issuer</p>}
        <p>
          {String(r.quantity)} {r.quantity === 1n ? "unit" : "units"} used · Beneficiary{" "}
          {beneficiary ? <Link href={"/a/" + r.beneficiary}>{beneficiary}</Link> : "None"}
        </p>
        {error && <p role="alert">Couldn’t refresh this receipt. Showing block {String(r.blockNumber)}.</p>}
        <p>
          <strong>{claimed ? "Claimed" : "Optional collectible"}</strong>
          {claimed
            ? owns ? " · You own this receipt." : account ? " · Another wallet holds this receipt." : " · Connect a wallet to check ownership."
            : canClaim ? " · You can mint this receipt."
              : <> · Only <Link href={"/a/" + r.holder}>{short(r.holder)}</Link>, the holder at use, can claim it.</>}
        </p>
        <p>
          This collectible is transferable. It grants no credit or additional uses.
        </p>
        {!error && account && (canClaim || owns) && (
          <Claim key={String(claimed) + account} id={id} custom transfer={owns} />
        )}
        <p>
          {nft
            ? "This records the delivery call. The NFT may have changed hands since."
            : "The call succeeded. Check the result with the target contract."}
        </p>
        <details className={styles.details}>
          <summary>Receipt details</summary>
          <p>Receipt checked at block {String(r.blockNumber)}</p>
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
