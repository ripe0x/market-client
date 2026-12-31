"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  erc721Abi,
  formatEther,
  getAddress,
  isAddress,
  maxUint256,
  parseEventLogs,
  zeroAddress,
  type Address,
} from "viem";
import { actions, native, shortAddress } from "@market/protocol";
import { Invocation, deliverySignature } from "@/app/native-preview/Invocation";
import { feeAbi, feeInput, feePercent, type FeeRole } from "@/lib/feeRoles";
import { knownAction } from "@/lib/marketRelease";
import { ConfirmationUnknown, rpcMessage, SubmissionUnknown } from "@/lib/rpcError";
import { controls, declaration } from "@/lib/actionInterface";
import { Button } from "@/components/ui";
import { Outcome } from "./Outcome";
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
export type Selection = { kind: Kind; title: string; maker?: Address; order?: native.NativeOrder };
export type TradeDraft = {
  qty: string;
  price: string;
  recipient: string;
  number: string;
  units: string;
};
export type Context = ReturnType<typeof useMarket>;
type Review = {
  proceedsBlock?: bigint;
  actionRecipient: boolean;
  plan: native.NativePlan;
  until: bigint;
  minimum?: bigint;
  gas: bigint;
  simulationBlock: bigint;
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
  draft?: TradeDraft;
  onDraft: (draft: TradeDraft) => void;
  onConnect: () => void;
  onBack: () => void;
  onDone: (msg: string, receiptId?: bigint) => void;
}) {
  const { pub, d, pending } = ctx;
  const account = ctx.account;
  const { id, spec, action } = info;
  const { kind, title, maker, order } = selected;
  const buying = kind === "buy" || kind === "useOnBuy";
  const using = kind === "use" || kind === "useOnBuy";
  const pricing = kind === "ask" || kind === "bid" || kind === "replaceBid";
  const partial = buying || kind === "sell";
  const showAmount = partial || pricing || kind === "use" || kind === "transfer";
  const [qty, setQty] = useState(draft?.qty ?? (pricing && order?.orderId ? String(order.quantity) : "1"));
  const [price, setPrice] = useState(draft?.price ?? (pricing && order?.orderId ? formatEther(order.price) : ""));
  const [recipient, setRecipient] = useState(kind === "transfer" ? "" : draft?.recipient || account || "");
  const generic = nftId === undefined && !role;
  const changingFee = using && role?.name === "Rate";
  const acquiring = buying || kind === "bid" || kind === "replaceBid";
  const withdraw = using && availableCredit !== undefined;
  const call = controls(spec, signature);
  const bounds = withdraw
    ? eth(spec.minNumber) + " to " + eth(spec.maxNumber)
    : spec.maxNumber === maxUint256 ? "Minimum " + spec.minNumber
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
  const [units, setUnits] = useState(draft?.units ?? "1");
  useEffect(() => {
    if (!account) onDraft({ qty, price, recipient, number, units });
  }, [account, onDraft, qty, price, recipient, number, units]);
  const [floor, setFloor] = useState("");
  const [review, setReview] = useState<Review>();
  const [ack, setAck] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<string>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const busy = pending || loading;
  const expiringPurchase = acquiring && spec.deadline > 0n;
  const recipientNeeded = (using && !changingFee) || kind === "transfer";
  const zeroRedemption = withdraw && spec.consumable && parseAmount(number.trim()) === 0n;
  const needsAcknowledgment = expiringPurchase || zeroRedemption || review?.minimum === 0n;

  async function prepare(until: bigint): Promise<Omit<Review, "gas" | "simulationBlock" | "outcome">> {
    if (!account) throw new Error("Connect your wallet to review.");
    const quantity = native.uintText(qty);
    native.positive(quantity);
    const operation = (op: native.NativeOperation) => native.planNativeOperation(pub, d, account, op);
    const destination = recipientNeeded ? validAddress(recipient) : account;
    const n = !using ? 0n : changingFee ? feeInput(number) : withdraw ? amount(number) : native.uintText(number);
    if (using && destination.toLowerCase() === action.toLowerCase())
      throw new Error("Choose a beneficiary other than this Action.");
    if (withdraw && role && (!n || n > availableCredit))
      throw new Error("Enter a positive amount up to " + eth(availableCredit) + ".");
    if (changingFee && !buying && n === BigInt(role.bps))
      throw new Error("The NFT fee is already " + feePercent(role.bps) + ".");
    if (using && (n < spec.minNumber || n > spec.maxNumber))
      throw new Error("Enter a value from " + bounds + ".");
    if (using) {
      const count = buying ? native.uintText(units) : quantity;
      if (!count || count > spec.maxUnits || count > quantity || (!buying && count > (info.balance ?? 0n)))
        throw new Error("Check the units to use against your quantity and the per-call limit.");
    }
    let proceedsBlock: bigint | undefined;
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
      proceedsBlock = blockNumber;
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
      if (minimum * quantity > net) throw new Error("Expected proceeds are below your minimum.");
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
      if (!floor && plan.net !== minimum) throw new Error("Proceeds changed. Review the new quote.");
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
    return { plan, until, minimum, proceedsBlock, actionRecipient };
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
        setReview({ ...prepared, gas: sim.estimatedGas, simulationBlock: sim.blockNumber, outcome });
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
        use: nftId !== undefined || role ? "Transaction confirmed." : "Action used.",
        ask: order?.orderId ? "Listing updated." : "Listed for sale.",
        bid: "Offer submitted.",
        replaceBid: "Offer updated.",
        sell: "Offer accepted. Check your proceeds in Yours.",
        cancelAsk: "Listing removed.",
        cancelBid: "Offer canceled. The remaining ETH is available to withdraw in Yours.",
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
            ? " NFT delivery verified."
            : " NFT ownership could not be confirmed. Check the collection.";
      }
      if (kind === "cancelAsk" && nftId !== undefined)
        msg += " Collect the NFT to return it to your wallet.";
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
            ? " Set the NFT fee to " + feePercent(Number(feeInput(number))) + "."
            : " Withdrew " + eth(amount(number)) + " to " + recipient.trim() + ".";
      } else if (using && nftId === undefined) msg += " Check the outcome on the target contract.";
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
      onDone(msg, receiptId);
    } catch (e) {
      if (e instanceof ConfirmationUnknown || e instanceof SubmissionUnknown) setUnconfirmed(e.message);
      else setError(rpcMessage(e, "Couldn’t prepare this transaction."));
    } finally {
      setLoading(false);
    }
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
  const previewSignature = withdraw ? "function withdraw(address to, uint256 amount)"
    : nftId !== undefined ? deliverySignature : signature;
  const preview = plan?.invocation && !role && nftId === undefined
    ? actions.describeAction(spec, declaration(previewSignature), plan.invocation)
    : undefined;
  // These come out of the seller's price. In a buyer's main summary they read as added charges.
  const deductions = plan?.deductions?.map((row, i) => (
    <div className={styles.pair} key={i}>
      <dt>{row.label}</dt>
      <dd>
        {eth(row.amount)} to {row.recipient}
      </dd>
    </div>
  ));
  let unitCount = 0n;
  let quantity = 0n;
  try {
    quantity = native.uintText(qty);
    if (using) unitCount = buying ? native.uintText(units) : quantity;
  } catch {
    // Wait for complete inputs before quoting.
  }
  const unitsText = String(unitCount);
  const purchase = buying && order && quantity > 0n && quantity <= order.quantity
    ? quantity * order.price : undefined;
  const validUse = using && unitCount > 0n && unitCount <= spec.maxUnits &&
    unitCount <= (buying ? quantity : info.balance ?? 0n);
  const cost = unitCount * spec.valuePerUnit;
  const canQuote = (buying || using) && (!buying || purchase !== undefined) && (!using || validUse);
  const optional = recipientNeeded && kind !== "transfer" && !call.beneficiaries.length;
  const recipientLabel = kind === "transfer" || role?.name === "Income" || (nftId !== undefined && using) ? "Recipient"
    : optional ? "Policy or receipt address" : call.label("Beneficiary", "Beneficiary");
  const beneficiary = (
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
  );
  return (
    <div className={styles.stack} onChangeCapture={!review && error ? () => setError("") : undefined}>
      <h2 ref={heading} tabIndex={-1}>{review ? "Review · " : ""}{title}</h2>
      {!!order?.orderId && (
        <details className={styles.disclosure}>
          <summary>
            {maker ? (kind === "sell" ? "Bidder" : "Selling holder") + " · " + shortAddress(maker, 8, 6)
              : kind === "ask" || kind === "cancelAsk" ? "Current listing" : "Current offer"}
            {" · "}{spec.supply > 1n ? order.quantity + " at " + eth(order.price) + " each" : eth(order.price)}
          </summary>
          <dl className={styles.list}>
            <dt>{maker ? kind === "sell" ? "Bidder" : "Selling holder" : "Your wallet"}</dt>
            <dd>{maker ?? account}</dd>
            <dt>Issuer</dt>
            <dd>{info.issuer}</dd>
            {buying && (
              <>
                <dt>Seller minimum per unit</dt>
                <dd>{eth(order.minNetPerUnit)}</dd>
                {plan?.net !== undefined && (
                  <>
                    <dt>Seller receives</dt>
                    <dd>{eth(plan.net)}</dd>
                  </>
                )}
                {deductions}
              </>
            )}
            <dt>Order</dt>
            <dd>#{String(order.orderId)}</dd>
          </dl>
        </details>
      )}
      {buying && !role && maker && maker.toLowerCase() !== info.issuer.toLowerCase() && (
        <p className={styles.hint}>
          {info.issuer.toLowerCase() === d.nftListings?.address.toLowerCase()
            ? "The listing helper issued this Action for the original NFT owner. The unit can change hands."
            : "The issuer can set the first price. The holder may not have set this price."}
        </p>
      )}
      {kind === "useOnBuy" && !role && nftId === undefined && (
        <p className={styles.hint}>If use fails, the purchase fails too. You may still pay gas.</p>
      )}
      {kind === "useOnBuy" && nftId !== undefined && (
        <p>The NFT goes to the recipient in this transaction. If delivery fails, the purchase fails too.</p>
      )}
      {kind === "buy" && !role && (
        <p>
          {nftId !== undefined
            ? "The NFT stays in custody until you collect it in a separate transaction. If collecting fails, you can try again, but the purchase isn’t refunded."
            : "You buy units now and use them later. If a later use fails, you keep the units, but the purchase isn’t refunded."}
        </p>
      )}
      {kind === "bid" && (
        <p>
          Your ETH stays in escrow until the offer fills or you cancel.
          {nftId === undefined && " If accepted, you receive the Action to use later. It isn’t tested until you use it."}
        </p>
      )}
      {kind === "replaceBid" && (
        <p>
          Enter the new unfilled quantity. Replacing your offer resets its priority. Any reduction becomes
          withdrawable credit.
        </p>
      )}
      {(kind === "bid" || kind === "replaceBid") && nftId !== undefined && (
        <p>If accepted, you’ll need a separate transaction to collect the NFT. Payment can settle even if delivery is paused.</p>
      )}
      {kind === "cancelBid" && (
        <p>Canceling moves the remaining ETH to your Market balance. Withdraw it from Yours.</p>
      )}
      {kind === "use" && nftId !== undefined && (
        <p>The NFT goes to the recipient and any active listing is removed in the same transaction.</p>
      )}
      {using && nftId === undefined && spec.consumable && !!info.ownAsk?.orderId && (
        <p>Using these units also removes any listing you have for this Action.</p>
      )}
      {kind === "cancelAsk" && (
        <p>
          {nftId !== undefined
            ? "The NFT stays in custody. Choose Collect NFT after removal to get it back."
            : "You keep your Action after removing the listing."}
        </p>
      )}
      {kind === "transfer" && (
        <p>Transfers these units and removes your listing. The recipient controls any future use.</p>
      )}
      {kind === "sweepSurplus" && <p>All surplus goes to {spec.surplusTo}.</p>}
      {kind === "sell" && <p>{nftId !== undefined ? "The buyer can collect the NFT after the sale." : "The buyer receives the units."} Any listing you have for this item will be removed.</p>}
      {role && (kind === "ask" || kind === "sell" || kind === "transfer") && (
        <p>
          {role.name === "Income"
            ? "When the unit changes hands, the new holder controls all remaining credit and future fees."
            : "When the unit changes hands, only the new holder can change the fee."}
        </p>
      )}
      {changingFee && <p>New NFT delivery Actions will use this fee. Existing Actions keep their original rate.</p>}
      {role?.name === "Rate" && acquiring && !using && <p>You’ll control the NFT fee. The current rate may change before settlement.</p>}
      {!role && !spec.consumable && (partial || pricing) && (
        <p>Reusable permissions can be used while listed. No balance or future income is reserved.</p>
      )}
      {availableCredit !== undefined && acquiring && (
        <p>
          {eth(availableCredit)} available now. The holder can withdraw before settlement.{" "}
          {withdraw
            ? "The purchase and withdrawal must both succeed. Check the amount and recipient."
            : "This order does not reserve any credit."}
        </p>
      )}
      {kind === "use" && spec.deadline > 0n && (
        <p>Use before <Deadline deadline={spec.deadline} offset={info.clockOffset} />.</p>
      )}
      {expiringPurchase && (
        <p>
          Use purchased units before <Deadline deadline={spec.deadline} offset={info.clockOffset} />. After expiry they become unusable without a refund.
          Assets held by the Action can become permanently inaccessible.
          {!buying && " You can still cancel the unfilled part of your offer for credit."}
        </p>
      )}
      {!review ? (
        <>
          {showAmount && (kind === "use" ? spec.maxUnits : spec.supply) > 1n && (
            <label>
              {kind === "use" ? call.label("Units", "Units to use") : "Quantity"}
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
              {spec.supply > 1n ? "Price per unit (ETH)" : "Price (ETH)"}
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
            <details open={!!floor}>
              <summary>Set a custom minimum</summary>
              <label>
                Minimum {kind === "ask" ? "per unit" : "total"} (ETH)
                <input
                  disabled={busy}
                  placeholder="Use current net proceeds"
                  inputMode="decimal"
                  value={floor}
                  onChange={(e) => setFloor(e.target.value)}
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
          {recipientNeeded && !optional && beneficiary}
          {withdraw && (
            <label>
              Withdrawal amount (ETH)
              {spec.maxNumber < maxUint256 ? (
                <span>{bounds}</span>
              ) : (
                spec.minNumber > 0n && <span>Minimum {eth(spec.minNumber)}</span>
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
            <>
              <label>
                New NFT fee (%)
                <input
                  disabled={busy}
                  inputMode="decimal"
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                />
              </label>
              <p className={styles.hint}>From 0% to 1% in steps of 0.01%. Enter 0 to turn off fees for new Actions.</p>
            </>
          )}
          {using && !withdraw && !changingFee && call.number && spec.minNumber !== spec.maxNumber && (
            <label>
              {call.label("Number", "Your choice") + " · " + bounds}
              {call.number.type === "bool" ? (
                <select value={number} disabled={busy} onChange={(e) => setNumber(e.target.value)}>
                  <option value="">Choose a value</option>
                  <option value="0">False (0)</option>
                  <option value="1">True (1)</option>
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
          {optional && (
            <details className={styles.disclosure}>
              <summary>Optional beneficiary</summary>
              <p className={styles.hint}>Defaults to your wallet. Only the policy or receipt can use this address.</p>
              {beneficiary}
            </details>
          )}
          {canQuote && (
            <div className={styles.price} aria-live="polite">
              {buying && using && !!cost && (
                <p className={styles.hint}>{eth(purchase!)} to buy + {eth(cost)} to use</p>
              )}
              {buying && using && spec.consumable && quantity > unitCount && (
                <p className={styles.hint}>Buy {qty} · use {unitsText} · keep {String(quantity - unitCount)}</p>
              )}
              <div className={styles.row}>
                <span>Total before gas</span>
                <strong>{eth((purchase ?? 0n) + cost)}</strong>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <dl className={styles.list}>
            {showAmount && kind !== "use" && spec.supply > 1n && (
              <>
                <dt>Quantity</dt>
                <dd>{qty}</dd>
              </>
            )}
            {changingFee && (
              <>
                <dt>New NFT fee</dt>
                <dd>{feePercent(Number(feeInput(number)))}</dd>
              </>
            )}
            {using && !role && nftId === undefined && (
              <>
                <dt>{spec.consumable ? "Units consumed" : "Units reused"}</dt>
                <dd>{unitsText}</dd>
              </>
            )}
            {pricing && (
              <>
                <dt>{spec.supply > 1n ? "Price per unit" : "Price"}</dt>
                <dd>{price} ETH</dd>
              </>
            )}
            {withdraw && (
              <>
                <dt>Required withdrawal</dt>
                <dd>{number} ETH</dd>
              </>
            )}
            {recipientNeeded && (
              <>
                <dt>{recipientLabel}</dt>
                <dd>{optional && recipient === account ? "Your wallet" : recipient}</dd>
              </>
            )}
            {plan?.gross !== undefined && (!buying || !!plan.executionValue) && (
              <>
                <dt>{buying ? "Purchase price" : "Gross"}</dt>
                <dd>{eth(plan.gross)}</dd>
              </>
            )}
            {!buying && deductions}
            {!buying && plan?.net !== undefined && (
              <>
                <dt>Expected seller net</dt>
                <dd>{eth(plan.net)}</dd>
              </>
            )}
            {review.minimum !== undefined && (
              <>
                <dt>Minimum {kind === "ask" ? "per unit" : "total"}</dt>
                <dd>{eth(review.minimum)}</dd>
              </>
            )}
            {!!plan?.executionValue && (
              <>
                <dt>Cost to use</dt>
                <dd>{eth(plan.executionValue)}</dd>
              </>
            )}
            {!role && !!plan?.position?.unitsRetained && (
              <>
                <dt>New units kept</dt>
                <dd>{String(plan.position.unitsRetained)}</dd>
              </>
            )}
            {plan?.refund !== undefined && plan.refund > 0n && (
              <>
                <dt>Credit released</dt>
                <dd>
                  {eth(plan.refund)} to {plan.refundTo}
                </dd>
              </>
            )}
            {plan?.bidEscrow !== undefined && (
              <>
                <dt>New escrow</dt>
                <dd>{eth(plan.bidEscrow)}</dd>
              </>
            )}
            {partial && (
              <>
                <dt>Valid through</dt>
                <dd>{expiry(review.until)}</dd>
              </>
            )}
            {using && !withdraw && !changingFee && call.number && spec.minNumber !== spec.maxNumber && (
              <>
                <dt>{call.label("Number", "Your choice")}</dt>
                <dd>{number}</dd>
              </>
            )}
            <dt>You send before gas</dt>
            <dd><strong>{eth(review.plan.call.value)}</strong></dd>
          </dl>
          {generic && using && account && <Outcome outcome={review.outcome} account={account} />}
          {caution && <p>{caution}</p>}
          {review.actionRecipient && (
            <p role="alert">
              You chose another Action. Anyone can send this ETH to its fixed surplus recipient. Check that address before signing.
            </p>
          )}
          <details className={styles.disclosure}>
            <summary>Simulation details</summary>
            <dl className={styles.list}>
              <dt>Estimated gas units</dt>
              <dd>{String(review.gas)}</dd>
              {review.proceedsBlock !== undefined && (
                <>
                  <dt>Proceeds quoted at block</dt>
                  <dd>{String(review.proceedsBlock)}</dd>
                </>
              )}
              <dt>Prepared at block</dt>
              <dd>{String(review.plan.call.blockNumber)}</dd>
              <dt>Simulation passed at</dt>
              <dd>Block {String(review.simulationBlock)}</dd>
            </dl>
          </details>
          {kind === "ask" && spec.supply > 1n && (
            <p>Expected net assumes a full fill. Partial fills use the displayed minimum per unit.</p>
          )}
          {preview && (
            <div className={styles.call}>
              {preview.matched && preview.resolved ? (
                <code>{preview.resolved}</code>
              ) : (
                <p>Function {spec.selector}</p>
              )}
              <p className={styles.mono}>Target · {spec.target}</p>
            </div>
          )}
          {plan?.invocation && (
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
              {expiringPurchase && "I understand expiry can permanently lock assets without a refund. "}
              {review.minimum === 0n && "I approve a zero minimum. I may receive nothing."}
            </label>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className={styles.actions}>
        <Button
          variant="secondary"
          size="medium"
          disabled={busy}
          onClick={() => {
            setError("");
            if (review) setReview(undefined);
            else onBack();
          }}
        >
          Back
        </Button>
        <Button
          size="medium"
          busy={busy}
          disabled={busy || (!!review && needsAcknowledgment && !ack)}
          onClick={submit}
        >
          {busy ? "Please wait…" : !account ? "Connect wallet to review" : review ? "Confirm" : "Review"}
        </Button>
      </div>
    </div>
  );
}
