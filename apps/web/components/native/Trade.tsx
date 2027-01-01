"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  erc721Abi,
  formatEther,
  getAddress,
  isAddress,
  maxUint256,
  parseEventLogs,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { actions, native, shortAddress } from "@market/protocol";
import { Invocation, deliverySignature } from "@/app/native-preview/Invocation";
import { feeAbi, feeInput, feePercent, type FeeRole } from "@/lib/feeRoles";
import { knownAction } from "@/lib/marketRelease";
import { ConfirmationUnknown, rpcMessage, SubmissionUnknown } from "@/lib/rpcError";
import { controls, declaration } from "@/lib/actionInterface";
import { Button } from "@/components/ui";
import { Outcome } from "./Outcome";
import { TxLink } from "./TxLink";
import type { useMarket } from "./useMarket";
import { amount as parseAmount, executionAbi } from "./listing";
import styles from "./Action.module.css";

type Kind =
  | "buy"
  | "useOnBuy"
  | "use"
  | "ask"
  | "bid"
  | "replaceBid"
  | "sell"
  | "cancelAsk"
  | "cancelBid"
  | "transfer"
  | "sweepSurplus";
export type Selection = { kind: Kind; title: string; initialQuantity?: bigint; maker?: Address; order?: native.NativeOrder };
export type TradeDraft = {
  qty: string;
  price: string;
  recipient: string;
  number: string;
  units: string;
};
export type Context = ReturnType<typeof useMarket>;
type Review = {
  actionRecipient: boolean;
  plan: native.NativePlan;
  until: bigint;
  minimum?: bigint;
  outcome?: native.NativeOutcome;
};

export function amount(s: string) {
  const wei = parseAmount(s.trim());
  if (wei === undefined) throw new Error("Enter ETH with up to 18 decimal places.");
  return wei;
}

export function validAddress(value: string) {
  if (!isAddress(value.trim()) || getAddress(value.trim()) === zeroAddress)
    throw new Error("Check the recipient address.");
  return getAddress(value.trim());
}

export const eth = (wei: bigint) => formatEther(wei) + " ETH";

export function expiry(deadline: bigint) {
  if (!deadline) return "Never";
  return deadline <= 8640000000000n
    ? new Date(Number(deadline) * 1000).toISOString().replace("T", " ").replace(".000Z", " UTC")
    : deadline.toString() + " Unix seconds";
}

// The local estimate is informational. Market state and simulation determine availability.
export function Deadline({ deadline, offset }: { deadline: bigint; offset?: number }) {
  const [now, setNow] = useState<number>();
  useEffect(() => {
    if (!deadline || deadline > 8640000000000n) return;
    let timer: ReturnType<typeof setTimeout>;
    const sync = () => {
      const seconds = Math.floor(Date.now() / 1000) + (offset ?? 0);
      setNow(seconds);
      const left = Number(deadline) - seconds;
      if (left > 0) timer = setTimeout(sync, left <= 120 ? 1000 : 30000);
    };
    sync();
    return () => clearTimeout(timer);
  }, [deadline, offset]);
  const left = Number(deadline) - (now ?? 0);
  const remaining = left < 120 ? left + "s"
    : left < 3600 ? Math.floor(left / 60) + "m"
    : left < 86400 ? Math.floor(left / 3600) + "h " + Math.floor(left / 60 % 60) + "m"
    : Math.floor(left / 86400) + "d " + Math.floor(left / 3600 % 24) + "h";
  return (
    <>
      {expiry(deadline)}
      {now && left > 0 && left <= 7 * 86400 && (
        <span title={offset === undefined ? "Estimated from your device clock" : "Estimated from the observed block time"}>
          {" · " + remaining + " left"}
        </span>
      )}
    </>
  );
}

export function Terms({ spec }: { spec: native.NativeSpec }) {
  return (
    <dl className={styles.list}>
      <dt>Target</dt>
      <dd>{spec.target}</dd>
      <dt>Target hash</dt>
      <dd>{spec.targetHash}</dd>
      <dt>Use</dt>
      <dd>{spec.consumable ? "Single use" : "Reusable"}</dd>
      <dt>Initial supply</dt>
      <dd>{String(spec.supply)}</dd>
      <dt>Maximum per call</dt>
      <dd>{String(spec.maxUnits)}</dd>
      <dt>Cost per unit used</dt>
      <dd>{eth(spec.valuePerUnit)}</dd>
      <dt>Expires</dt>
      <dd>{expiry(spec.deadline)}</dd>
      <dt>Surplus recipient</dt>
      <dd>{spec.surplusTo}</dd>
      <dt>Policy</dt>
      <dd>{spec.policy === zeroAddress ? "None" : spec.policy}</dd>
      {spec.policy !== zeroAddress && (
        <>
          <dt>Policy hash</dt>
          <dd>{spec.policyHash}</dd>
          <dt>Policy data</dt>
          <dd>{spec.policyConfig}</dd>
        </>
      )}
    </dl>
  );
}

export function Trade({
  ctx,
  role,
  availableCredit,
  info,
  selected,
  nftId,
  signature,
  caution,
  deliverable,
  draft,
  onDraft,
  onConnect,
  onBack,
  onDone,
}: {
  ctx: Context;
  role?: FeeRole;
  availableCredit?: bigint;
  info: Awaited<ReturnType<typeof import("./readViews").readDetail>>;
  selected: Selection;
  nftId?: bigint;
  signature: string;
  caution?: string;
  deliverable: boolean;
  draft?: TradeDraft;
  onDraft: (draft: TradeDraft) => void;
  onConnect: () => void;
  onBack: () => void;
  onDone: (msg: string, hash: Hex, receiptId?: bigint) => void;
}) {
  const { pub, d, pending } = ctx;
  const account = ctx.account;
  const { id, spec, action } = info;
  const { title, maker, order } = selected;
  // Canceling an NFT listing offers the NFT back. Using the unit returns it and clears the ask together.
  const canReturn = selected.kind === "cancelAsk" && nftId !== undefined && deliverable;
  const [keep, setKeep] = useState(false);
  const kind: Kind = canReturn && !keep ? "use" : selected.kind;
  const buying = kind === "buy" || kind === "useOnBuy";
  const using = kind === "use" || kind === "useOnBuy";
  const pricing = kind === "ask" || kind === "bid" || kind === "replaceBid";
  const partial = buying || kind === "sell";
  const showAmount = partial || pricing || kind === "use" || kind === "transfer";
  const [qty, setQty] = useState(draft?.qty ?? (pricing && order?.orderId ? String(order.quantity) : String(selected.initialQuantity ?? 1n)));
  const [price, setPrice] = useState(draft?.price ?? (pricing && order?.orderId ? formatEther(order.price) : ""));
  const [recipient, setRecipient] = useState(kind === "transfer" ? "" : draft?.recipient || account || "");
  const generic = nftId === undefined && !role;
  const changingFee = using && role?.name === "Rate";
  const acquiring = buying || kind === "bid" || kind === "replaceBid";
  const withdraw = using && availableCredit !== undefined;
  const call = controls(spec, signature);
  const bounds = withdraw
    ? eth(spec.minNumber) + " to " + eth(spec.maxNumber)
    : spec.maxNumber === maxUint256 ? spec.minNumber + " or more"
    : String(spec.minNumber) + " to " + String(spec.maxNumber);
  const query = useSearchParams();
  const [number, setNumber] = useState(() => {
    if (draft) return draft.number;
    if (withdraw || changingFee) return "";
    if (spec.minNumber === spec.maxNumber) return String(spec.minNumber);
    // An untrusted link can suggest one editable integer. Never select or submit a trade.
    const input = query.get("number");
    if (!using || call.number?.type !== "uint256" || !input || input.length > 78 ||
        query.get("chain") !== String(d.chainId) || query.get("market")?.toLowerCase() !== d.market.toLowerCase() ||
        query.get("action") !== String(id)) return "";
    try {
      const value = native.uintText(input);
      return value >= spec.minNumber && value <= spec.maxNumber ? input : "";
    } catch {
      return "";
    }
  });
  const [units, setUnits] = useState(draft?.units ?? String(selected.initialQuantity ?? 1n));
  useEffect(() => {
    if (!account) onDraft({ qty, price, recipient, number, units });
  }, [account, onDraft, qty, price, recipient, number, units]);
  const [floor, setFloor] = useState("");
  const [customFloor, setCustomFloor] = useState(false);
  const [review, setReview] = useState<Review>();
  const [ack, setAck] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<string>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const busy = pending || loading;
  const recipientNeeded = (using && !changingFee) || kind === "transfer";
  const zeroRedemption = withdraw && spec.consumable && parseAmount(number.trim()) === 0n;
  const needsAcknowledgment = zeroRedemption || review?.minimum === 0n;

  function wholeNumber() {
    try {
      return native.uintText(number);
    } catch {
      throw new Error("Enter a whole number from " + bounds + ".");
    }
  }

  async function prepare(until: bigint): Promise<Omit<Review, "outcome">> {
    if (!account) throw new Error("Connect your wallet to review.");
    const quantity = native.uintText(qty);
    native.positive(quantity);
    const operation = (op: native.NativeOperation) => native.planNativeOperation(pub, d, account, op);
    const destination = recipientNeeded ? validAddress(recipient) : account;
    const n = !using ? 0n : changingFee ? feeInput(number) : withdraw ? amount(number) : wholeNumber();
    if (using && destination.toLowerCase() === action.toLowerCase())
      throw new Error("Choose a recipient other than this Action.");
    if (withdraw && role && (!n || n > availableCredit))
      throw new Error("Enter a positive amount up to " + eth(availableCredit) + ".");
    if (changingFee && !buying && n === BigInt(role.bps))
      throw new Error("The Market fee is already " + feePercent(role.bps) + ".");
    if (using && (n < spec.minNumber || n > spec.maxNumber))
      throw new Error((withdraw ? "Enter an amount from " : "Enter a whole number from ") + bounds + ".");
    if (using) {
      const count = buying ? native.uintText(units) : quantity;
      if (!count || count > spec.maxUnits || count > quantity || (!buying && count > (info.balance ?? 0n)))
        throw new Error("Enter a number of units to use, up to " + (spec.maxUnits < (buying ? quantity : info.balance ?? 0n) ? spec.maxUnits : buying ? quantity : info.balance ?? 0n) + ".");
    }
    let plan: native.NativePlan;
    let minimum: bigint | undefined;
    if (buying) {
      plan = await native.planNativeBuy(pub, d, {
        id,
        account,
        seller: maker!,
        quantity,
        orderId: order!.orderId,
        expectedGross: quantity * order!.price,
        deadline: until,
        ...(using ? { useUnits: native.uintText(units), beneficiary: destination, number: n } : {}),
      });
    } else if (kind === "use") {
      plan = await native.planNativeExecution(pub, d, {
        id,
        account,
        quantity,
        beneficiary: destination,
        number: n,
      });
    } else if (kind === "transfer") {
      plan = await operation({ kind, id, quantity, recipient: destination, from: account });
    } else if (kind === "ask") {
      const rate = amount(price);
      const gross = quantity * rate;
      const blockNumber = await native.nativeBlock(pub, d);
      const payouts = await pub.readContract({
        address: action,
        abi: native.nativeActionAbi,
        functionName: "salePayouts",
        args: [quantity, gross],
        blockNumber,
        account,
      });
      const net = payouts.reduce((acc, p) => acc - p.amount, gross);
      if (net < 0n) throw new Error("Deductions exceed the price.");
      const deductions = await native.nativeDeductions(
        pub,
        d,
        action,
        quantity,
        gross,
        net,
        account,
        blockNumber,
      );
      minimum = floor ? amount(floor) : net / quantity;
      if (minimum * quantity > net) throw new Error("You’d receive less than your minimum. Lower the minimum or raise the price.");
      plan = { ...(await operation({ kind, id, quantity, price: rate, minNet: minimum })), net, deductions };
    } else if (kind === "sell") {
      minimum = floor
        ? amount(floor)
        : (
            await pub.readContract({
              address: d.market,
              abi: native.nativeMarketAbi,
              functionName: "quoteSell",
              args: [id, account, maker!, quantity],
              account,
              blockNumber: await native.nativeBlock(pub, d),
            })
          )[1];
      plan = await native.planNativeSell(pub, d, {
        id,
        account,
        bidder: maker!,
        quantity,
        orderId: order!.orderId,
        expectedGross: order!.price * quantity,
        deadline: until,
        minNet: minimum,
      });
      if (!floor && plan.net !== minimum) throw new Error("The amount you receive changed. Review again.");
    } else if (kind === "bid") {
      plan = await operation({ kind, id, quantity, price: amount(price) });
    } else if (kind === "replaceBid") {
      plan = await operation({
        kind,
        id,
        quantity,
        price: amount(price),
        expectedOrderId: order!.orderId,
        expectedRemaining: order!.quantity,
      });
    } else {
      plan = await operation({ kind, id });
    }
    if (kind === "cancelBid" || kind === "cancelAsk" || kind === "ask") {
      const old = await native.nativeOrderAt(
        pub,
        d,
        id,
        kind === "cancelBid" ? "bid" : "ask",
        account,
        plan.call.blockNumber,
      );
      if (old.orderId !== (order?.orderId ?? 0n) || old.quantity !== (order?.quantity ?? 0n))
        throw new Error("Your order changed. Close this form and select it again.");
    }
    if (changingFee) {
      const [current] = await pub.readContract({
        address: spec.target,
        abi: feeAbi,
        functionName: "currentFee",
        blockNumber: plan.call.blockNumber,
      });
      if (current !== role.bps) throw new Error("The fee changed. Go back and refresh before setting a new fee.");
    }
    const actionRecipient = withdraw && n > 0n &&
      await knownAction(pub, d, destination, plan.call.blockNumber);
    return { plan, until, minimum, actionRecipient };
  }

  async function submit() {
    if (busy) return;
    if (!account) {
      onConnect();
      return;
    }
    setLoading(true);
    setError("");
    try {
      if (!review) {
        const until = partial ? (await pub.getBlock()).timestamp + 600n : 0n;
        const prepared = await prepare(until);
        const sim = await native.simulateNative(pub, d, prepared.plan.call);
        if (prepared.minimum !== undefined) setFloor(formatEther(prepared.minimum));
        const outcome = generic && using
          ? await native.previewNativeOutcome(pub, d, prepared.plan.call, action, sim.blockNumber) : undefined;
        setReview({ ...prepared, outcome });
        setAck(false);
        return;
      }
      const receipt = await ctx.run(async () => {
        const { plan, actionRecipient } = await prepare(review.until);
        if (actionRecipient !== review.actionRecipient)
          throw new Error("The recipient changed. Review the withdrawal again.");
        const saved = review.plan;
        if (
          plan.call.data !== saved.call.data ||
          plan.call.value !== saved.call.value ||
          plan.net !== saved.net ||
          plan.refund !== saved.refund ||
          plan.deductions?.some(
            (p, i) =>
              p.amount !== saved.deductions?.[i]?.amount || p.recipient !== saved.deductions[i]!.recipient,
          ) ||
          plan.deductions?.length !== saved.deductions?.length
        ) {
          throw new Error("The quote changed. Review the new amounts before signing.");
        }
        return plan;
      }, title);
      let msg = {
        buy: nftId !== undefined ? "Purchase confirmed. Collect the NFT when ready." : "Action purchased.",
        useOnBuy: nftId !== undefined ? "Purchase confirmed." : "Purchased and used.",
        use: canReturn ? "Listing canceled." : nftId !== undefined || role ? "Transaction confirmed." : "Action used.",
        ask: order?.orderId ? "Listing updated." : "Listed for sale.",
        bid: "Offer submitted.",
        replaceBid: "Offer updated.",
        sell: "Offer accepted. " + eth(received(review.plan)) + " added to your balance.",
        cancelAsk: "Listing canceled." + (nftId !== undefined ? " The NFT is still in Market." : ""),
        cancelBid: "Offer canceled. " + eth(review.plan.refund ?? 0n) + " added to your balance.",
        transfer: "Transfer confirmed.",
        sweepSurplus: "Surplus sent.",
      }[kind];
      if (using && nftId !== undefined) {
        const owner = await pub
          .readContract({
            address: spec.target,
            abi: erc721Abi,
            functionName: "ownerOf",
            args: [nftId],
            blockNumber: receipt.blockNumber,
          })
          .catch(() => null);
        msg +=
          owner && owner.toLowerCase() === recipient.trim().toLowerCase()
            ? " The NFT is in " + (owner.toLowerCase() === account.toLowerCase() ? "your wallet." : owner + ".")
            : " Couldn’t confirm where the NFT is. Check the collection before trying again.";
      }
      if (using && role) {
        const confirmed = parseEventLogs({ abi: feeAbi, logs: receipt.logs }).some((log) => {
          if (log.address.toLowerCase() !== spec.target.toLowerCase()) return false;
          if (role.name === "Rate")
            return log.eventName === "RateChanged" && BigInt(log.args.rate) === feeInput(number);
          return log.eventName === "Withdrawn" &&
            log.args.owner.toLowerCase() === action.toLowerCase() &&
            log.args.recipient.toLowerCase() === recipient.trim().toLowerCase() &&
            log.args.amount === amount(number);
        });
        msg += !confirmed
          ? " Could not verify the result. Check the transaction before trying again."
          : changingFee
            ? " The Market fee is now " + feePercent(Number(feeInput(number))) + "."
            : " Withdrew " + eth(amount(number)) + " to " + recipient.trim() + ".";
      }
      let receiptId: bigint | undefined;
      if (using && spec.consumable) {
        const execution = parseEventLogs({ abi: executionAbi, logs: receipt.logs }).find(
          (event) =>
            event.address.toLowerCase() === d.market.toLowerCase() &&
            event.args.id === id &&
            event.args.holder.toLowerCase() === account.toLowerCase(),
        );
        if (execution?.args.receiptId) receiptId = execution.args.receiptId;
      }
      onDone(msg, receipt.transactionHash, receiptId);
    } catch (e) {
      if (e instanceof ConfirmationUnknown || e instanceof SubmissionUnknown) setUnconfirmed(e.message);
      else setError(rpcMessage(e, "Couldn’t prepare this transaction."));
    } finally {
      setLoading(false);
    }
  }

  // Royalties can also go to the seller. Count everything this wallet would be credited.
  function received(plan: native.NativePlan) {
    return (plan.deductions ?? []).reduce(
      (sum, row) => row.recipient.toLowerCase() === account?.toLowerCase() ? sum + row.amount : sum, plan.net ?? 0n);
  }

  const heading = useRef<HTMLHeadingElement>(null);
  const reviewing = !!review;
  useEffect(() => {
    const el = heading.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const box = el.getBoundingClientRect();
    if (box.top < 0 || box.bottom > window.innerHeight / 2) el.scrollIntoView({ block: "start" });
  }, [reviewing]);

  if (unconfirmed) return (
    <div className={styles.stack}>
      <p role="alert">{unconfirmed}</p>
      <Button onClick={onBack}>Close</Button>
    </div>
  );

  const plan = review?.plan;
  const nft = nftId !== undefined;
  const previewSignature = withdraw ? "function withdraw(address to, uint256 amount)"
    : nft ? deliverySignature : signature;
  const preview = plan?.invocation && generic
    ? actions.describeAction(spec, declaration(previewSignature), plan.invocation)
    : undefined;
  let unitCount = 0n;
  let quantity = 0n;
  try {
    quantity = native.uintText(qty);
    if (using) unitCount = buying ? native.uintText(units) : quantity;
  } catch {
    // Wait for complete inputs before quoting.
  }
  const purchase = buying && order && quantity > 0n && quantity <= order.quantity
    ? quantity * order.price : undefined;
  const validUse = using && unitCount > 0n && unitCount <= spec.maxUnits &&
    unitCount <= (buying ? quantity : info.balance ?? 0n);
  const cost = unitCount * spec.valuePerUnit;
  const total = (purchase ?? 0n) + cost;
  const canQuote = (buying || using) && (!buying || purchase !== undefined) && (!using || validUse);
  const many = spec.supply > 1n;
  const choosesNumber = using && !withdraw && !changingFee && !!call.number && spec.minNumber !== spec.maxNumber;
  const numberLabel = call.matched && call.number?.name ? call.number.name : "Number";
  // Without a policy, an address the call ignores only labels the receipt.
  const ignored = recipientNeeded && kind !== "transfer" && !withdraw && !nft && !call.beneficiaries.length;
  const asksRecipient = recipientNeeded && !canReturn && (!ignored || spec.policy !== zeroAddress);
  const recipientLabel = ignored ? "Policy address"
    : generic && using && call.matched && call.beneficiaries.length
      ? "Recipient · " + call.beneficiaries.map(b => b.name).join(", ") : "Recipient";
  const clearsListing = !!info.ownAsk?.orderId && !canReturn &&
    (kind === "sell" || kind === "transfer" || (kind === "use" && spec.consumable));
  const row = (label: string, value: ReactNode) => <><dt>{label}</dt><dd>{value}</dd></>;
  const noInputs = selected.kind === "cancelBid" || kind === "sweepSurplus" || (selected.kind === "cancelAsk" && !canReturn);
  const working = ctx.stage?.step === "wallet" ? "Confirm in your wallet"
    : ctx.stage?.step === "confirming" ? "Confirming…" : "Checking…";

  // One place says what each operation does that its title and fields don't.
  const notes: ReactNode[] = [];
  if (!review) {
    if (kind === "buy" && !role) notes.push(nft
      ? "The NFT stays in custody until you collect it in a separate transaction. If collecting fails, you can try again, but the purchase isn’t refunded."
      : "It isn’t tested until you use it. If a later use fails, you keep it, but the purchase isn’t refunded.");
    if (kind === "bid") notes.push("Your ETH is held until the offer fills or you cancel it." +
      (role ? "" : nft ? " If accepted, you collect the NFT in a second transaction."
        : " If accepted, you receive the Action to use later. It isn’t tested until you use it."));
    if (kind === "replaceBid") notes.push("Enter the new unfilled quantity. Replacing your offer resets its priority. Any reduction goes to your Market balance.");
    if (kind === "cancelBid") notes.push("The unfilled ETH goes to your Market balance.");
    if (selected.kind === "cancelAsk" && nft && !deliverable) notes.push("The NFT can’t currently be returned, so it stays in Market.");
    if (kind === "transfer") notes.push("The recipient controls any future use.");
    if (kind === "sweepSurplus") notes.push("All surplus goes to " + spec.surplusTo + ".");
    if (changingFee) notes.push("Existing Actions keep their original rate.");
    if (role?.name === "Rate" && acquiring && !using) notes.push("The current rate may change before settlement.");
    if (!role && !spec.consumable && acquiring) notes.push("This is reusable. The holder can keep using it until you own it, and no balance is reserved.");
  } else {
    if (kind === "useOnBuy") notes.push((nft ? "If delivery fails" : "If use fails") + ", the purchase fails too. You may still pay gas.");
    if (kind === "ask" && many) notes.push("These amounts assume every unit sells. A smaller sale pays at least the minimum for each unit sold.");
  }
  if (clearsListing) notes.push("This also cancels your listing.");
  if (role && (kind === "ask" || kind === "sell" || kind === "transfer")) notes.push(role.name === "Income"
    ? "Whoever receives this controls all remaining balance and future fees."
    : "Only whoever receives this can change the fee.");
  if (availableCredit !== undefined && acquiring) notes.push(eth(availableCredit) + " available now. The holder can withdraw it before you own this. " +
    (withdraw ? "If the withdrawal fails, the purchase fails too." : "No balance is reserved."));
  if (spec.deadline > 0n && (acquiring || kind === "use")) notes.push(<>
    Use by <Deadline deadline={spec.deadline} offset={info.clockOffset} />.
    {acquiring && " No refund after that."}
    {kind === "bid" || kind === "replaceBid" ? " You can still cancel an unfilled offer." : ""}
  </>);

  return (
    <div className={styles.stack} onChangeCapture={!review && error ? () => setError("") : undefined}>
      <h2 ref={heading} tabIndex={-1}>{review ? "Review · " : ""}{title}</h2>
      {maker && order && (
        <details className={styles.disclosure}>
          <summary>
            {kind === "sell" ? "Offer from " : "Seller · "}{shortAddress(maker, 8, 6)}
            {many && " · " + order.quantity + " at " + eth(order.price) + " each"}
          </summary>
          <dl className={styles.list}>
            {row(kind === "sell" ? "Buyer" : "Seller", maker)}
            {generic && maker.toLowerCase() !== info.issuer.toLowerCase() && row("Creator", info.issuer)}
            {buying && row("Seller’s minimum" + (many ? " each" : ""), eth(order.minNetPerUnit))}
            {buying && plan?.net !== undefined && (
              <>
                {row("Seller receives", eth(plan.net))}
                {plan.deductions?.map((part, i) => (
                  <div className={styles.pair} key={i}>{row(part.label, eth(part.amount) + " to " + part.recipient)}</div>
                ))}
              </>
            )}
          </dl>
        </details>
      )}
      {!review ? (
        <>
          {canReturn && (
            <fieldset className={styles.choice} disabled={busy}>
              <legend>What happens to the NFT?</legend>
              <label className={styles.check}>
                <input type="radio" name="custody" checked={!keep} onChange={() => setKeep(false)} />
                Return it to my wallet
              </label>
              <label className={styles.check}>
                <input type="radio" name="custody" checked={keep} onChange={() => setKeep(true)} />
                Keep it in Market to list again
              </label>
            </fieldset>
          )}
          {showAmount && !canReturn && (kind === "use" ? spec.maxUnits : spec.supply) > 1n && (
            <label>
              {kind === "use" ? "Units to use" + (call.matched && call.units.length ? " · " + call.units.map(u => u.name).join(", ") : "") : "Quantity"}
              <input
                disabled={busy}
                inputMode="numeric"
                value={qty}
                onChange={(e) => {
                  setQty(e.target.value);
                  setFloor("");
                }}
              />
            </label>
          )}
          {pricing && (
            <label>
              {many ? "Price per unit (ETH)" : "Price (ETH)"}
              <input
                autoFocus
                disabled={busy}
                inputMode="decimal"
                value={price}
                onChange={(e) => {
                  setPrice(e.target.value);
                  setFloor("");
                }}
              />
            </label>
          )}
          {(kind === "ask" || kind === "sell") && (
            <details open={customFloor}>
              <summary>Set a custom minimum</summary>
              <label>
                Minimum {kind === "ask" && many ? "per unit" : "you receive"} (ETH)
                <input
                  disabled={busy}
                  placeholder="Same as you receive"
                  inputMode="decimal"
                  value={floor}
                  onChange={(e) => { setFloor(e.target.value); setCustomFloor(!!e.target.value.trim()); }}
                />
              </label>
            </details>
          )}
          {kind === "useOnBuy" && spec.maxUnits > 1n && (
            <label>
              {call.label("Units", "Units to use now")}
              <input
                disabled={busy}
                inputMode="numeric"
                value={units}
                onChange={(e) => setUnits(e.target.value)}
              />
            </label>
          )}
          {asksRecipient && (
            <label>
              {recipientLabel}
              <input
                spellCheck={false}
                disabled={busy}
                value={recipient}
                placeholder={!account ? "Your connected wallet" : undefined}
                onChange={(e) => setRecipient(e.target.value)}
              />
            </label>
          )}
          {withdraw && (
            <label>
              Withdrawal amount (ETH)
              {spec.maxNumber < maxUint256 ? (
                <span>{bounds}</span>
              ) : (
                spec.minNumber > 0n && <span>{eth(spec.minNumber)} or more</span>
              )}
              <input
                disabled={busy}
                inputMode="decimal"
                value={number}
                onChange={(e) => setNumber(e.target.value)}
              />
            </label>
          )}
          {withdraw && role && (
            <Button variant="text" disabled={busy} onClick={() => setNumber(formatEther(availableCredit))}>
              Use full balance
            </Button>
          )}
          {changingFee && (
            <label>
              New Market fee, 0 to 1 (%)
              <input
                disabled={busy}
                inputMode="decimal"
                value={number}
                onChange={(e) => setNumber(e.target.value)}
              />
            </label>
          )}
          {choosesNumber && (
            <label>
              {numberLabel + (call.number!.type === "bool" ? "" : " · " + bounds)}
              {call.number!.type === "bool" ? (
                <select value={number} disabled={busy} onChange={(e) => setNumber(e.target.value)}>
                  <option value="">Choose</option>
                  <option value="1">True</option>
                  <option value="0">False</option>
                </select>
              ) : (
                <input
                  disabled={busy}
                  inputMode={spec.maxNumber === maxUint256 || number.startsWith("0x") ? "text" : "numeric"}
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                />
              )}
            </label>
          )}
          {canQuote && total > 0n && (
            <div className={styles.price} aria-live="polite">
              {buying && using && !!cost && (
                <p className={styles.hint}>{eth(purchase!)} to buy + {eth(cost)} to use</p>
              )}
              {buying && using && spec.consumable && quantity > unitCount && (
                <p className={styles.hint}>Buy {qty} · use {String(unitCount)} · keep {String(quantity - unitCount)}</p>
              )}
              <div className={styles.row}>
                <span>Total before gas</span>
                <strong>{eth(total)}</strong>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <dl className={styles.list}>
            {showAmount && kind !== "use" && many && row("Quantity", qty)}
            {using && !role && !nft && (spec.maxUnits > 1n || (buying && quantity > unitCount)) &&
              row(buying ? "Use now" : "Units to use", String(unitCount))}
            {buying && using && spec.consumable && quantity > unitCount && row("Keep", String(quantity - unitCount))}
            {changingFee && row("New Market fee", feePercent(Number(feeInput(number))))}
            {choosesNumber && row(numberLabel, call.number!.type === "bool" ? number === "1" ? "True" : "False" : number)}
            {withdraw && row("Withdraw", number + " ETH")}
            {asksRecipient && row(recipientLabel, recipient.trim().toLowerCase() === account?.toLowerCase() ? "Your wallet" : recipient)}
            {canReturn && row("NFT", keep ? "Stays in Market" : "Returns to your wallet")}
            {pricing && row(many ? "Price per unit" : "Price", price + " ETH")}
            {buying && !!plan?.executionValue && (
              <>
                {row("To buy", eth(plan.gross!))}
                {row("To use", eth(plan.executionValue))}
              </>
            )}
            {(kind === "ask" || kind === "sell") && plan?.net !== undefined && (
              <>
                {(kind === "sell" || many) && plan.gross !== undefined && row("Total price", eth(plan.gross))}
                {plan.deductions?.map((part, i) => (
                  <div className={styles.pair} key={i}>
                    {row(part.label, eth(part.amount) + (part.recipient.toLowerCase() === account?.toLowerCase() ? " to you" : ""))}
                  </div>
                ))}
                {row("You receive", <strong>{eth(received(plan))}</strong>)}
                {(customFloor || many || review.minimum === 0n) && review.minimum !== undefined &&
                  row("Minimum " + (kind === "ask" && many ? "per unit" : "you accept"), eth(review.minimum))}
              </>
            )}
            {plan?.bidEscrow !== undefined && row("Total held", eth(plan.bidEscrow))}
            {plan?.refund !== undefined && plan.refund > 0n &&
              row(kind === "sweepSurplus" ? "Sent to " + shortAddress(spec.surplusTo) : "Added to your balance", eth(plan.refund))}
            {plan!.call.value > 0n && row("Total before gas", <strong>{eth(plan!.call.value)}</strong>)}
          </dl>
          {generic && using && account && <Outcome outcome={review.outcome} account={account} />}
          {caution && <p>{caution}</p>}
          {review.actionRecipient && (
            <p role="alert">
              You chose another Action. Anyone can send this ETH to its fixed surplus recipient. Check that address before signing.
            </p>
          )}
          {plan?.invocation && !nft && (
            <details className={styles.disclosure} open={!!preview && !preview.matched && preview.slots.some(slot => slot.source === "Fixed")}>
              <summary>Contract call</summary>
              <Invocation spec={spec} preview={plan.invocation} signature={previewSignature} />
            </details>
          )}
          {needsAcknowledgment && (
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={ack}
                disabled={busy}
                onChange={(e) => setAck(e.target.checked)}
              />
              {zeroRedemption && "I understand I’m using units for a withdrawal of 0 ETH. "}
              {review.minimum === 0n && "I approve a zero minimum. I may receive nothing."}
            </label>
          )}
        </>
      )}
      {notes.map((note, i) => <p key={i}>{note}</p>)}
      {error && <p role="alert">{error}</p>}
      <div className={styles.actions}>
        <Button
          variant="secondary"
          size="medium"
          disabled={busy}
          onClick={() => {
            setError("");
            if (review && !noInputs) {
              setReview(undefined);
              // A minimum filled in by the last quote must not outlive that quote.
              if (!customFloor) setFloor("");
            }
            else onBack();
          }}
        >
          {review && !noInputs ? "Edit" : selected.kind === "cancelAsk" ? "Keep listing" : selected.kind === "cancelBid" ? "Keep offer" : "Cancel"}
        </Button>
        <Button
          size="medium"
          busy={busy}
          disabled={busy || (!!review && needsAcknowledgment && !ack)}
          onClick={submit}
        >
          {busy ? working : !account ? "Connect wallet to review" : review ? "Confirm" : "Review"}
        </Button>
      </div>
      {ctx.stage?.step === "confirming" && (
        <p role="status">Sent. <TxLink chainId={d.chainId} hash={ctx.stage.hash}>View transaction</TxLink></p>
      )}
    </div>
  );
}
