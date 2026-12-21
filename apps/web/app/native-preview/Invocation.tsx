import { getAddress, isAddress, isHex, keccak256, type AbiFunction, type Hex, type PublicClient } from "viem";
import { actions, native } from "@market/protocol";
import { declaration, supported } from "@/lib/actionInterface";
import styles from "./preview.module.css";

export const deliverySignature = "function transferFrom(address from, address to, uint256 tokenId)";

export function Invocation({
  spec,
  signature,
  preview,
}: {
  spec: native.NativeSpec;
  signature: string;
  preview?: Hex;
}) {
  const call = actions.describeAction(spec, declaration(signature), preview);
  return (
    <div className={styles.invocation}>
      <h3>Invocation rule</h3>
      <code>{call.rule}</code>
      <p className={styles.mono}>Target {spec.target}</p>
      {call.matched ? (
        <p>Interpreted with the supplied ABI. Check target behavior separately.</p>
      ) : (
        <p>
          {signature.trim() ? "Declaration incompatible or unsupported. " : ""}Showing the selector and raw
          words.
        </p>
      )}
      {call.slots.length > 0 && (
        <dl className={styles.slots}>
          {call.slots.map((slot, i) => (
            <div key={i}>
              <dt>
                {slot.name} {slot.type}
              </dt>
              <dd>
                {slot.source === "Fixed" && "Fixed · "}
                {slot.value}
              </dd>
              {slot.resolved !== null && <dd>→ {slot.resolved}</dd>}
            </div>
          ))}
        </dl>
      )}
      {preview && (
        <>
          <h3>Call preview</h3>
          {call.resolved === null ? (
            <p>Could not match the preview to this rule.</p>
          ) : (
            <code>{call.resolved}</code>
          )}
          <details>
            <summary>Raw target calldata</summary>
            <pre>{preview}</pre>
          </details>
        </>
      )}
    </div>
  );
}

export type Input = {
  source: "Fixed" | "Self" | "Holder" | "Beneficiary" | "Units" | "Number";
  value: string;
  max: string;
};
export const blank: Input = { source: "Fixed", value: "", max: "" };
export type Creation = { target: string; surplus: string; signature: string; inputs: Input[] };
export const emptyCreation: Creation = { target: "", surplus: "", signature: "", inputs: [] };

function checkedAddress(value: string, label: string) {
  const text = value.trim();
  if (!isAddress(text, { strict: true })) throw new Error("Check the " + label + " address and checksum.");
  return getAddress(text);
}

function argument(input: Input, type: string): actions.Argument {
  const { source, value, max } = input;
  if (source === "Number") return actions.number(native.uintText(value), native.uintText(max));
  if (source !== "Fixed") return actions[source];
  const text = value.trim();
  switch (actions.argumentKind(type)) {
    case "uint":
      return native.uintText(text);
    case "address":
      return checkedAddress(text, "literal");
    case "bytes":
      if (isHex(text)) return text;
      break;
    case "bool":
      if (text === "true" || text === "false") return text === "true";
      break;
  }
  throw new Error("Provide a valid " + type + " value.");
}

export async function buildTerms(
  pub: PublicClient,
  deployment: native.NativeDeployment,
  form: Creation,
  options?: Partial<
    Pick<native.NativeSpec, "consumable" | "deadline" | "valuePerUnit" | "supply" | "maxUnits">
  >,
) {
  const fn = declaration(form.signature);
  if (!fn) throw new Error("Enter a Solidity function declaration.");
  const target = checkedAddress(form.target, "target");
  const surplusRecipient = checkedAddress(form.surplus, "surplus recipient");
  const args = fn.inputs.map(({ type }, i) => argument(form.inputs[i] ?? blank, type));
  const blockNumber = await native.nativeBlock(pub, deployment);
  const code = await pub.getCode({ address: target, blockNumber });
  if (!code || code === "0x") throw new Error("No deployed code at this target.");
  const spec = actions.defineAction({
    ...options,
    fn,
    target,
    targetHash: keccak256(code),
    surplusRecipient,
    args,
  });
  return { spec, blockNumber };
}

export function CreationForm({
  form,
  change,
  build,
  busy,
  available,
}: {
  form: Creation;
  change: (next: Creation) => void;
  build: () => void;
  busy: boolean;
  available: boolean;
}) {
  const fn = declaration(form.signature);

  return (
    <>
      <p>One consumable unit · no expiry · no policy · 0 ETH to use</p>
      <div className={styles.fields}>
        <label>
          Target contract
          <input
            disabled={busy}
            value={form.target}
            onChange={(e) => change({ ...form, target: e.target.value })}
          />
        </label>
        <label>
          Surplus recipient
          <input
            disabled={busy}
            value={form.surplus}
            onChange={(e) => change({ ...form, surplus: e.target.value })}
          />
        </label>
      </div>
      <label>
        Function declaration
        <input
          className={styles.mono}
          disabled={busy}
          value={form.signature}
          placeholder={deliverySignature}
          onChange={(e) => change({ ...form, signature: e.target.value, inputs: [] })}
        />
      </label>
      {form.signature && !supported(fn) && (
        <p>
          Use a function with up to eight address, bool, uint or fixed bytes inputs. For other layouts use the
          raw specification.
        </p>
      )}
      {supported(fn) && <ArgumentFields fn={fn} form={form} change={change} busy={busy} />}
      <button
        disabled={!available || busy || !supported(fn) || !form.target || !form.surplus}
        onClick={build}
      >
        Build terms
      </button>
    </>
  );
}

export function ArgumentFields({
  fn,
  form,
  change,
  busy,
}: {
  fn: AbiFunction;
  form: Creation;
  change: (next: Creation) => void;
  busy: boolean;
}) {
  return fn.inputs.map(({ type, name }, i) => {
    const input = form.inputs[i] ?? blank;
    const kind = actions.argumentKind(type);
    const update = (patch: Partial<Input>) => {
      const inputs = form.inputs.slice();
      inputs[i] = { ...input, ...patch };
      change({ ...form, inputs });
    };
    return (
      <fieldset key={i} className={styles.argument} disabled={busy}>
        <legend>
          {name || "Argument " + (i + 1)} · {type}
        </legend>
        <div className={styles.fields}>
          <label>
            Source
            <select
              value={input.source}
              onChange={(e) => {
                const source = e.target.value as Input["source"];
                update(
                  kind === "bool" && source === "Number"
                    ? { source, value: "0", max: "1" }
                    : { ...blank, source },
                );
              }}
            >
              <option>Fixed</option>
              {kind === "address" && (
                <>
                  <option value="Self">Action address</option>
                  <option value="Holder">Holder address</option>
                  <option value="Beneficiary">Beneficiary</option>
                </>
              )}
              {(kind === "uint" || kind === "bool") && (
                <option
                  value="Number"
                  disabled={form.inputs.some((v, index) => index !== i && v?.source === "Number")}
                >
                  Number range
                </option>
              )}
              {kind === "uint" && <option value="Units">Units used</option>}
            </select>
          </label>
          {input.source === "Fixed" && (
            <label>
              Literal value
              {kind === "bool" ? (
                <select value={input.value} onChange={(e) => update({ value: e.target.value })}>
                  <option value="">Choose a value</option>
                  <option>true</option>
                  <option>false</option>
                </select>
              ) : (
                <input
                  placeholder={type}
                  value={input.value}
                  onChange={(e) => update({ value: e.target.value })}
                />
              )}
            </label>
          )}
          {input.source === "Number" && (
            <>
              <label>
                Minimum
                <input value={input.value} onChange={(e) => update({ value: e.target.value })} />
              </label>
              <label>
                Maximum
                <input value={input.max} onChange={(e) => update({ max: e.target.value })} />
              </label>
            </>
          )}
        </div>
      </fieldset>
    );
  });
}
