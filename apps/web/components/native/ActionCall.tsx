import { type native } from "@market/protocol";
import { blank, type Creation } from "@/app/native-preview/Invocation";
import { controls, declaration, supported } from "@/lib/actionInterface";
import s from "./Action.module.css";

type Row = { name: string; type: string; source: string; value: string };

function numberRange(min: string, max: string, unit = "") {
  if (min && min === max) return "Always " + min + unit;
  return "Holder chooses " + (min || "?") + " – " + (max || "?") + unit;
}

function sourceValue(row: Row) {
  switch (row.source) {
    case "Self":
      return "Action address";
    case "Holder":
      return "Holder address";
    case "Beneficiary":
      return "Holder picks an address";
    case "Units":
      return "Units used";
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
        {!rows.length && "()"}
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
  numberUnit,
}: {
  spec: native.NativeSpec;
  signature: string;
  origin: string;
  numberUnit: string;
}) {
  const call = controls(spec, signature);
  const name = call.matched ? declaration(signature)!.name : spec.selector;
  const rows = call.slots.map((slot) =>
    slot.source === "Number"
      ? { ...slot, value: numberRange(String(spec.minNumber), String(spec.maxNumber), numberUnit) }
      : slot,
  );
  return <Call name={name} rows={rows} origin={call.matched ? origin : "Raw selector"} />;
}
