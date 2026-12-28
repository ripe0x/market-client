"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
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
import { native } from "@market/protocol";
import { Invocation, deliverySignature } from "@/app/native-preview/Invocation";
import { controls } from "@/lib/actionInterface";
import { Button } from "@/components/ui";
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
export type Context = ReturnType<typeof useMarket>;
type Review = {
  proceedsBlock?: bigint;
  plan: native.NativePlan;
  until: bigint;
  minimum?: bigint;
  gas: bigint;
  simulationBlock: bigint;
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

export function Terms({ spec }: { spec: native.NativeSpec }) {
  return (
    <dl className={styles.list}>
      <dt>Target</dt>
      <dd>{spec.target}</dd>
      <dt>Target hash</dt>
      <dd>{spec.targetHash}</dd>
      <dt>Use</dt>
      <dd>{spec.consumable ? "Consumable" : "Reusable"}</dd>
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
  availableCredit,
  info,
  selected,
  nftId,
  signature,
  onBack,
  onDone,
}: {
  ctx: Context;
  availableCredit?: bigint;
  info: native.NativeInspection;
  selected: Selection;
  nftId?: bigint;
  signature: string;
  onBack: () => void;
  onDone: (msg: string) => void;
}) {
  const { pub, d, pending } = ctx;
  const account = ctx.account!;
  const { id, spec, action } = info;
  const { kind, title, maker, order } = selected;
  const buying = kind === "buy" || kind === "useOnBuy";
  const using = kind === "use" || kind === "useOnBuy";
  const pricing = kind === "ask" || kind === "bid" || kind === "replaceBid";
  const partial = buying || kind === "sell";
  const showAmount = partial || pricing || kind === "use" || kind === "transfer";
  const [qty, setQty] = useState(pricing && order?.orderId ? String(order.quantity) : "1");
  const [price, setPrice] = useState(pricing && order?.orderId ? formatEther(order.price) : "");
  const [recipient, setRecipient] = useState(kind === "transfer" ? "" : account.toString());
  const withdraw = using && availableCredit !== undefined;
  const call = controls(spec, signature);
  const bounds = withdraw
    ? eth(spec.minNumber) + " to " + eth(spec.maxNumber)
    : spec.maxNumber === maxUint256 ? "Minimum " + spec.minNumber
    : String(spec.minNumber) + " to " + String(spec.maxNumber);
  const query = useSearchParams();
  const [number, setNumber] = useState(() => {
    if (withdraw) return "";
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
  const [units, setUnits] = useState("1");
  const [floor, setFloor] = useState("");
  const [review, setReview] = useState<Review>();
  const [ack, setAck] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const busy = pending || loading;
  const expiringPurchase = (buying || kind === "bid" || kind === "replaceBid") && spec.deadline > 0n;
  const recipientNeeded = using || kind === "transfer";
  const needsAcknowledgment = expiringPurchase || review?.minimum === 0n;

  async function prepare(until: bigint): Promise<Omit<Review, "gas" | "simulationBlock">> {
    const quantity = native.uintText(qty);
    native.positive(quantity);
    const operation = (op: native.NativeOperation) => native.planNativeOperation(pub, d, account, op);
    const destination = recipientNeeded ? validAddress(recipient) : account;
    const n = !using ? 0n : withdraw ? amount(number) : native.uintText(number);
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
    return { plan, until, minimum, proceedsBlock };
  }

  async function submit() {
    if (busy) return;
    setLoading(true);
    setError("");
    try {
      if (!review) {
        const until = partial ? (await pub.getBlock()).timestamp + 600n : 0n;
        const prepared = await prepare(until);
        const sim = await native.simulateNative(pub, d, prepared.plan.call);
        if (prepared.minimum !== undefined) setFloor(formatEther(prepared.minimum));
        setReview({ ...prepared, gas: sim.estimatedGas, simulationBlock: sim.blockNumber });
        setAck(false);
        return;
      }
      const receipt = await ctx.run(async () => {
        const { plan } = await prepare(review.until);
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
      let msg = "Transaction confirmed.";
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
        msg += " The NFT remains with the Action. Take delivery to retrieve it.";
      if (using && nftId === undefined) msg += " Check the outcome on the target contract.";
      if (using && spec.consumable) {
        const execution = parseEventLogs({ abi: executionAbi, logs: receipt.logs }).find(
          (event) =>
            event.address.toLowerCase() === d.market.toLowerCase() &&
            event.args.id === id &&
            event.args.holder.toLowerCase() === account.toLowerCase(),
        );
        if (execution?.args.receiptId)
          msg += " Receipt #" + execution.args.receiptId + " can be claimed in Yours.";
      }
      onDone(msg);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The transaction could not be prepared.");
    } finally {
      setLoading(false);
    }
  }

  const plan = review?.plan;
  let unitCount = 0n;
  if (using) {
    try {
      unitCount = native.uintText(buying ? units : qty);
    } catch {
      // The input can be incomplete until review.
    }
  }
  const unitsText = String(unitCount);
  const beneficiary = (
    <label>
      {kind === "transfer" ? "Recipient" : call.label("Beneficiary", "Beneficiary")}
      <input
        spellCheck={false}
        disabled={busy}
        value={recipient}
        onChange={(e) => setRecipient(e.target.value)}
      />
    </label>
  );
  return (
    <div className={styles.stack} onChangeCapture={!review && error ? () => setError("") : undefined}>
      <h2>{title}</h2>
      {maker && (
        <p>
          {kind === "sell" ? "Bidder" : "Selling holder"}<br />
          <span className={styles.mono}>{maker}</span>
        </p>
      )}
      {buying && maker && maker.toLowerCase() !== info.issuer.toLowerCase() && (
        <div>
          <p>Issuer<br /><span className={styles.mono}>{info.issuer}</span></p>
          <p className={styles.hint}>
            {info.issuer.toLowerCase() === d.nftListings?.address.toLowerCase()
              ? "The listing helper issued this Action for the original NFT owner. The unit can change hands."
              : "The issuer can set the first price. The holder address alone doesn’t prove who listed the units."}
          </p>
        </div>
      )}
      {!!order?.orderId && (
        <p>
          Order #{String(order.orderId)} · {String(order.quantity)} × {eth(order.price)}
        </p>
      )}
      {kind === "buy" && (
        <p>
          You acquire units. Payment can settle while delivery is paused. A later failure gives no refund.
        </p>
      )}
      {kind === "bid" && (
        <p>
          Your ETH stays in escrow until the offer fills or you cancel. You acquire units, not immediate
          delivery.
        </p>
      )}
      {kind === "replaceBid" && (
        <p>
          Enter the new unfilled quantity. Replacing your bid resets its priority. Any reduction becomes
          withdrawable credit.
        </p>
      )}
      {kind === "cancelAsk" && (
        <p>
          This removes your listing. You keep your units.
          {nftId !== undefined ? " The NFT stays in custody until you take delivery." : ""}
        </p>
      )}
      {kind === "transfer" && (
        <p>Transfers these units and removes your listing. The recipient controls any future use.</p>
      )}
      {kind === "sweepSurplus" && <p>All surplus goes to {spec.surplusTo}.</p>}
      {kind === "sell" && <p>You sell units to this bidder. Your listing will be removed.</p>}
      {!spec.consumable && (partial || pricing) && (
        <p>Reusable permissions can be used while listed. No balance or future income is reserved.</p>
      )}
      {availableCredit !== undefined && (
        <p>
          Action credit at block {String(info.blockNumber)} · {eth(availableCredit)}. The holder can withdraw
          before settlement.{" "}
          {withdraw
            ? "The transaction requires your exact withdrawal to succeed."
            : "This order does not reserve any credit."}
        </p>
      )}
      {expiringPurchase && (
        <p>
          Expires {expiry(spec.deadline)}. No refund. Assets held by this Action can become permanently
          inaccessible. Verify an independent recovery path or accept permanent commitment.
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
              Price per unit (ETH)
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
          {recipientNeeded &&
            (kind === "transfer" || call.beneficiaries.length ? (
              beneficiary
            ) : (
              <details className={styles.disclosure}>
                <summary>Optional beneficiary</summary>
                <p className={styles.hint}>
                  The target call omits this address. A policy or receipt can still use it.
                </p>
                {beneficiary}
              </details>
            ))}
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
          {using && !withdraw && call.number && spec.minNumber !== spec.maxNumber && (
            <label>
              {call.label("Number", "Your choice")} · {bounds}
              {call.number.type === "bool" ? (
                <select value={number} disabled={busy} onChange={(e) => setNumber(e.target.value)}>
                  <option value="">Choose a value</option>
                  <option value="0">False (0)</option>
                  <option value="1">True (1)</option>
                </select>
              ) : (
                <input
                  disabled={busy}
                  inputMode={number.startsWith("0x") ? "text" : "numeric"}
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                />
              )}
            </label>
          )}
          {using && nftId === undefined && (
            <div className={styles.row}>
              <span>
                {spec.consumable ? "Consumes " : "Reuses "}
                {unitCount ? unitsText : "—"} of up to {String(spec.maxUnits)} per call
              </span>
              <strong>
                {unitCount > 0n && unitCount <= spec.maxUnits
                  ? eth(unitCount * spec.valuePerUnit) + " to use"
                  : "Check quantity"}
              </strong>
            </div>
          )}
        </>
      ) : (
        <>
          <dl className={styles.list}>
            {showAmount && kind !== "use" && (
              <>
                <dt>Quantity</dt>
                <dd>{qty}</dd>
              </>
            )}
            {using && (
              <>
                <dt>{spec.consumable ? "Units consumed" : "Units reused"}</dt>
                <dd>{unitsText}</dd>
              </>
            )}
            {pricing && (
              <>
                <dt>Price per unit</dt>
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
                <dt>{kind === "transfer" ? "Recipient" : "Beneficiary"}</dt>
                <dd>{recipient}</dd>
              </>
            )}
            {plan?.gross !== undefined && (
              <>
                <dt>Gross</dt>
                <dd>{eth(plan.gross)}</dd>
              </>
            )}
            {plan?.deductions?.map((row, i) => (
              <div className={styles.pair} key={i}>
                <dt>{row.label}</dt>
                <dd>
                  {eth(row.amount)} to {row.recipient}
                </dd>
              </div>
            ))}
            {buying && order && (
              <>
                <dt>Seller minimum per unit</dt>
                <dd>{eth(order.minNetPerUnit)}</dd>
              </>
            )}
            {plan?.net !== undefined && (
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
            {plan?.executionValue !== undefined && (
              <>
                <dt>Cost to use</dt>
                <dd>{eth(plan.executionValue)}</dd>
              </>
            )}
            {plan?.position?.unitsRetained !== undefined && (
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
            {using && !withdraw && number.startsWith("0x") && (
              <>
                <dt>{call.label("Number", "Your choice")} · hex</dt>
                <dd>{number}</dd>
              </>
            )}
            <dt>Estimated gas</dt>
            <dd>{String(review.gas)}</dd>
            <dt>You send before gas</dt>
            <dd>{eth(review.plan.call.value)}</dd>
          </dl>
          {kind === "ask" && spec.supply > 1n && (
            <p>Expected net assumes a full fill. Partial fills use the displayed minimum per unit.</p>
          )}
          {plan?.invocation && (
            <Invocation
              spec={spec}
              preview={plan.invocation}
              signature={
                withdraw
                  ? "function withdraw(address to, uint256 amount)"
                  : nftId !== undefined
                    ? deliverySignature
                    : signature
              }
            />
          )}
          {needsAcknowledgment && (
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={ack}
                disabled={busy}
                onChange={(e) => setAck(e.target.checked)}
              />
              {expiringPurchase
                ? "I understand expiry can permanently lock assets without a refund."
                : "I approve a zero minimum. I may receive nothing."}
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
          {busy ? "Please wait…" : review ? "Confirm" : "Review"}
        </Button>
      </div>
    </div>
  );
}
