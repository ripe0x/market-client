import type { ReactNode } from "react";
import { type native } from "@market/protocol";
import { formatEther, maxUint256 } from "viem";
import { blank, type Creation } from "@/app/native-preview/Invocation";
import { controls, declaration, supported } from "@/lib/actionInterface";
import s from "./Action.module.css";

type Row = { name: string; type: string; source: string; value: string };

function numberRange(min: string, max: string) {
  if (min && min === max) return "Always " + min;
  if (max === String(maxUint256)) return "Chosen when used, " + min + " or more";
  return "Chosen when used, " + (min || "?") + " to " + (max || "?");
}

function sourceValue(row: Row) {
  switch (row.source) {
    case "Self":
      return "This Action’s address";
    case "Holder":
      return "The user’s wallet";
    case "Beneficiary":
      return "Chosen when used";
    case "Units":
      return "Number of units used";
    default:
      return row.value;
  }
}

function Call({ name, rows, origin }: { name: string; rows: Row[]; origin: string }) {
  return (
    <div className={s.call}>
      <div className={s.row}>
        <span className={s.kicker}>Contract call</span>
        <span className={s.origin}>{origin}</span>
      </div>
      <code>
        {name}
        {!rows.length && origin !== "Raw selector" && "()"}
      </code>
      {!!rows.length && (
        <dl>
          {rows.map((row, i) => (
            <div key={i}>
              <dt>
                {row.name} <span>{row.type}</span>
              </dt>
              <dd>
                {row.source === "Fixed" && <span>Fixed · </span>}
                {sourceValue(row)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

export function DraftCall({ form }: { form: Creation }) {
  const fn = declaration(form.signature);
  if (!supported(fn)) return <p>Choose a function or enter its declaration to preview the call.</p>;
  const rows = fn.inputs.map(({ name, type }, i) => {
    const { source, value, max } = form.inputs[i] ?? blank;
    const display =
      source === "Number" ? numberRange(value, max) : source === "Fixed" ? value || "Unset" : source;
    return { name: name || "Argument " + (i + 1), type, source, value: display };
  });
  return <Call name={fn.name} rows={rows} origin="Draft" />;
}

export function ActionCall({
  spec,
  signature,
  origin,
  withdrawal,
  children,
}: {
  spec: native.NativeSpec;
  signature: string;
  origin: string;
  withdrawal: boolean;
  children?: ReactNode;
}) {
  const call = controls(spec, signature);
  const name = call.matched ? declaration(signature)!.name : spec.selector;
  const rows = call.slots.map((slot, i) => {
    const row = call.matched ? slot : { ...slot, name: "Input " + (i + 1), type: "" };
    if (slot.source !== "Number") return row;
    const show = (value: bigint) => withdrawal ? formatEther(value) + " ETH" : String(value);
    const range = withdrawal && spec.maxNumber === maxUint256
      ? "Chosen when used, " + show(spec.minNumber) + " or more, up to the balance"
      : numberRange(show(spec.minNumber), show(spec.maxNumber));
    return { ...row, value: range };
  });
  return (
    <>
      <Call name={name} rows={rows} origin={call.matched ? origin : "Raw selector"} />
      {children}
    </>
  );
}
