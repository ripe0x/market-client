import { useMemo } from "react";
import { isAddress, type Hex } from "viem";
import { Button } from "@/components/ui";
import { ArgumentFields, type Creation } from "@/app/native-preview/Invocation";
import { declaration, functionsFromAbi, supported } from "@/lib/actionInterface";
import { useInterface } from "./useInterface";
import s from "./Action.module.css";

export type Draft = Creation & { abi: string; runtimeHash?: Hex };

function readAbi(abi: string) {
  if (!abi.trim()) return;
  try {
    return functionsFromAbi(JSON.parse(abi));
  } catch {
    return null;
  }
}

export function FunctionPicker({
  form,
  change,
  busy,
  onRaw,
}: {
  form: Draft;
  change: (next: Draft) => void;
  busy: boolean;
  onRaw: () => void;
}) {
  const { abi } = form;
  const lookup = useInterface(form.target);
  const fn = declaration(form.signature);
  const pasted = useMemo(() => readAbi(abi), [abi]);
  const signatures = pasted === undefined ? lookup.data?.signatures : pasted;
  const message =
    pasted === null
      ? "Enter a JSON ABI array."
      : pasted
        ? "Pasted ABI"
        : lookup.isFetching
          ? "Looking up the contract…"
          : (lookup.data?.source ??
            (lookup.isError ? "No ABI available. Enter a function or import an ABI under Advanced options." : ""));
  const selected =
    (pasted || form.runtimeHash === lookup.data?.runtimeHash) && signatures?.includes(form.signature)
      ? form.signature
      : "";
  const select = (signature: string, runtimeHash?: Hex) =>
    change({ ...form, runtimeHash, signature, inputs: [] });
  return (
    <>
      <label>
        Target contract
        <input
          disabled={busy}
          placeholder="0x…"
          spellCheck={false}
          autoComplete="off"
          value={form.target}
          onChange={(e) => {
            change({
              ...form,
              abi: "",
              runtimeHash: undefined,
              target: e.target.value.trim(),
              signature: "",
              inputs: [],
            });
          }}
        />
      </label>
      {form.target && !isAddress(form.target) && <p>Check the contract address and checksum.</p>}
      {message && (
        <p className={s.hint} aria-live="polite">
          {message}
          {!!signatures?.length &&
            " · " + signatures.length + " compatible " + (signatures.length === 1 ? "function" : "functions")}
          {signatures?.length === 0 && " · No compatible functions"}
        </p>
      )}
      {!!signatures?.length && (
        <label>
          Contract function
          <select
            disabled={busy}
            value={selected}
            onChange={(e) => select(e.target.value, pasted ? undefined : lookup.data?.runtimeHash)}
          >
            <option value="">{selected ? "Enter a function manually" : "Choose a function"}</option>
            {signatures.map((signature) => (
              <option key={signature} value={signature}>
                {signature.slice(9)}
              </option>
            ))}
          </select>
        </label>
      )}
      {!selected && (
        <label>
          Function declaration
          <input
            disabled={busy}
            spellCheck={false}
            value={form.signature}
            maxLength={4096}
            placeholder="function mint(address to, uint256 quantity)"
            onChange={(e) => select(e.target.value)}
          />
        </label>
      )}
      <details className={s.disclosure}>
        <summary>Advanced options</summary>
        <details className={s.disclosure}>
          <summary>Paste contract ABI</summary>
          <label>
            ABI JSON
            <textarea
              rows={4}
              disabled={busy}
              spellCheck={false}
              maxLength={500000}
              value={abi}
              onChange={(e) => {
                change({ ...form, abi: e.target.value, signature: "", inputs: [], runtimeHash: undefined });
              }}
            />
          </label>
        </details>
        <Button variant="text" disabled={busy} onClick={onRaw}>Spec JSON</Button>
      </details>
      {(fn?.stateMutability === "view" || fn?.stateMutability === "pure") && (
        <p className={s.hint}>
          This is a read-only function. A successful call still consumes any single-use units.
        </p>
      )}
      {form.signature && !supported(fn) && (
        <p>Use up to eight address, bool, uint or fixed bytes inputs. Other layouts require a raw spec.</p>
      )}
      {supported(fn) && (
        <>
          {!fn.inputs.length && <p>This function takes no arguments.</p>}
          <ArgumentFields
            fn={fn}
            form={form}
            change={(next) => change({ ...form, inputs: next.inputs })}
            busy={busy}
          />
        </>
      )}
    </>
  );
}
