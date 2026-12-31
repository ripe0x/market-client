"use client";

import { useState } from "react";
import { isAddressEqual } from "viem";
import { native } from "@market/protocol";
import { Button } from "@/components/ui";
import { rpcMessage } from "@/lib/rpcError";
import { useMarket } from "./useMarket";
import { validAddress } from "./Trade";
import s from "./Market.module.css";

type Review = { op: native.NativeOperation; plan: native.NativePlan };
export function Transfers() {
  const { pub, d, account, run, pending } = useMarket();
  const [mode, setMode] = useState("batch");
  const [recipient, setRecipient] = useState("");
  const [entries, setEntries] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const [review, setReview] = useState<Review>();
  const busy = pending || loading;
  async function submit() {
    if (!account || busy) return;
    setLoading(true);
    setStatus("");
    try {
      if (review) {
        await run(
          async () => {
            const fresh = await native.planNativeOperation(pub, d, account, review.op);
            if (fresh.call.data !== review.plan.call.data) throw new Error("Review the transaction again.");
            return fresh;
          },
          mode === "batch" ? "Batch transfer" : "Change operator approval",
        );
        setStatus("Transaction confirmed.");
        setReview(undefined);
        setEntries("");
        setRecipient("");
        return;
      }
      const address = validAddress(recipient);
      if (isAddressEqual(address, account)) throw new Error("Choose another address.");
      let op: native.NativeOperation;
      if (mode === "batch") {
        const ids: bigint[] = [],
          quantities: bigint[] = [];
        for (const row of entries.trim().split("\n")) {
          const pair = row.trim().split(/\s+/);
          if (pair.length !== 2) throw new Error("Use one numeric ID and quantity per line.");
          const id = native.uintText(pair[0]!),
            qty = native.uintText(pair[1]!);
          native.positive(id);
          native.positive(qty);
          if (ids.includes(id)) throw new Error("Combine duplicate IDs.");
          ids.push(id);
          quantities.push(qty);
        }
        op = { kind: "batchTransfer", from: account, recipient: address, ids, quantities };
      } else op = { kind: "approval", operator: address, approved: mode === "grant" };
      const plan = await native.planNativeOperation(pub, d, account, op);
      await native.simulateNative(pub, d, plan.call);
      setReview({ op, plan });
    } catch (e) {
      setStatus(rpcMessage(e, "Couldn’t complete this transaction."));
    } finally {
      setLoading(false);
    }
  }
  return (
    <details className={s.info}>
      <summary>Batch transfers and transfer permissions</summary>
      <fieldset className={s.fields} disabled={busy || !!review}>
        <label>
          Operation
          <select
            value={mode}
            onChange={(e) => {
              setMode(e.target.value);
              setStatus("");
              setRecipient("");
            }}
          >
            <option value="batch">Batch transfer</option>
            <option value="revoke">Revoke operator</option>
            <option value="grant">Approve operator</option>
          </select>
        </label>
        <label>
          {mode === "batch" ? "Recipient" : "Operator"}
          <input value={recipient} onChange={(e) => setRecipient(e.target.value)} />
        </label>
        {mode === "batch" && (
          <label>
            ID and quantity per line
            <textarea rows={3} value={entries} onChange={(e) => setEntries(e.target.value)} />
          </label>
        )}
      </fieldset>
      <p>
        {mode === "batch"
          ? "Sending units removes your listings for those Actions."
          : mode === "grant"
            ? "This operator can transfer all your current and future Market units and receipts, including NFT delivery units, until revoked."
            : "Revocation stops future transfers by this operator."}
      </p>
      {review && (
        <p>
          {review.plan.description} Destination · {recipient} · 0 ETH before gas
        </p>
      )}
      <div className={s.actions}>
        {review && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setReview(undefined);
              setStatus("");
            }}
          >
            Back
          </Button>
        )}
        <Button disabled={busy} onClick={submit}>
          {review
            ? mode === "grant"
              ? "Approve all transfers"
              : mode === "batch"
                ? "Confirm batch transfer"
                : "Revoke operator"
            : "Review operation"}
        </Button>
      </div>
      <p role="status">{status}</p>
    </details>
  );
}
