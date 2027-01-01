import {
  decodeAbiParameters, encodeAbiParameters, encodeFunctionData, encodeFunctionResult,
  getAddress, isAddress, maxUint256, toFunctionSelector, zeroAddress, zeroHash,
  type AbiFunction, type AbiParameter, type Address, type Hex,
} from "viem";
import { nativeActionAbi, type NativeSpec } from "./native";

// Keep wire tags in the same order as Types.sol. No literal is reserved.
export const Self = Symbol("Self");
export const Holder = Symbol("Holder");
export const Beneficiary = Symbol("Beneficiary");
export const Units = Symbol("Units");
const roles = [Self, Holder, Beneficiary, Units] as const;
const sources = ["Fixed", "Self", "Holder", "Beneficiary", "Units", "Number"];
const range = Symbol("Number");
export function number(min: bigint, max: bigint) {
  return { kind: range, min, max } as const;
}
export type Argument = Hex | boolean | bigint | typeof roles[number] | ReturnType<typeof number>;

export function argumentKind(type: string) {
  if (type === "address" || type === "bool") return type;
  if (/^uint(?:[1-9]\d{0,2})$/.test(type)) {
    const width = Number(type.slice(4));
    if (width <= 256 && width % 8 === 0) return "uint";
  }
  if (/^bytes(?:[1-9]|[12]\d|3[0-2])$/.test(type)) return "bytes";
  return null;
}

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
const uint = (n: bigint, max = maxUint256) => typeof n === "bigint" && n >= 0n && n <= max;
const bytes = (x: Hex, length: number) => /^0x[\da-fA-F]*$/.test(x) && x.length === 2 + length * 2;
const equal = (a: Hex, b: Hex) => a.toLowerCase() === b.toLowerCase();

function encodeRule(fn: AbiFunction, args: readonly Argument[], maxUnits: bigint, valuePerUnit: bigint) {
  check(fn.type === "function" && fn.inputs.length === args.length && args.length <= 8,
    "Expected one argument per input, at most eight.");
  check(valuePerUnit === 0n || fn.stateMutability === "payable", "Execution ETH requires a payable function.");
  let minNumber = 0n, maxNumber = 0n, seenNumber = false;
  const words = fn.inputs.map((input, i) => {
    const { type } = input, arg = args[i];
    const kind = argumentKind(type);
    check(kind, `Unsupported input ${type}. Use the raw spec for this call.`);
    const limit = kind === "uint" ? (1n << BigInt(type.slice(4))) - 1n : kind === "bool" ? 1n : 0n;
    const error = `Argument ${i + 1} must fit ${type}.`;
    if (arg && typeof arg === "object" && arg.kind === range) {
      check(!seenNumber, "Only one Number argument is allowed.");
      check((kind === "uint" || kind === "bool") && uint(arg.max, limit) && uint(arg.min, arg.max), error);
      seenNumber = true;
      minNumber = arg.min;
      maxNumber = arg.max;
      return { source: 5, value: zeroHash };
    }
    if (typeof arg === "symbol") {
      const source = roles.indexOf(arg) + 1;
      check(source && (arg === Units ? kind === "uint" && uint(maxUnits, limit) : kind === "address"), error);
      return { source, value: zeroHash };
    }
    if (kind === "uint") check(typeof arg === "bigint" && uint(arg, limit), error);
    if (kind === "bool") check(typeof arg === "boolean", error);
    if (kind === "address") check(typeof arg === "string" && isAddress(arg), error);
    if (kind === "bytes") check(typeof arg === "string" && bytes(arg, Number(type.slice(5))), error);
    return { source: 0, value: encodeAbiParameters([input], [arg]) };
  });
  return { selector: toFunctionSelector(fn), words, minNumber, maxNumber };
}

type Definition = Pick<NativeSpec, "target" | "targetHash"> &
  Partial<Pick<NativeSpec, "supply" | "maxUnits" | "consumable" | "deadline" | "valuePerUnit" |
    "policy" | "policyHash" | "policyConfig">> & {
    fn: AbiFunction;
    args: readonly Argument[];
    surplusRecipient: Address;
  };

/** Build one canonical Spec. The caller supplies code pins. Only the chain can
 * check code identity, deadline freshness, permissions and policy behavior. */
export function defineAction({
  fn, args, target, targetHash, surplusRecipient, supply = 1n, maxUnits = 1n,
  consumable = true, deadline = 0n, valuePerUnit = 0n,
  policy = zeroAddress, policyHash = zeroHash, policyConfig = "0x", ...extra
}: Definition): NativeSpec {
  check(!Object.keys(extra).length, "Unknown Action settings: " + Object.keys(extra).join(", "));
  check(isAddress(target) && target !== zeroAddress && bytes(targetHash, 32) && targetHash !== zeroHash,
    "Provide a target and its runtime code hash.");
  check(isAddress(surplusRecipient) && surplusRecipient !== zeroAddress, "Provide a surplus recipient.");
  check(uint(supply) && uint(maxUnits, supply) && maxUnits > 0n, "Require 0 < maxUnits <= supply.");
  check(typeof consumable === "boolean" && uint(deadline, (1n << 64n) - 1n), "Invalid lifecycle terms.");
  check(uint(valuePerUnit, maxUint256 / maxUnits), "Execution payment exceeds uint256.");
  check(isAddress(policy) && bytes(policyHash, 32) && /^0x(?:[\da-fA-F]{2}){0,512}$/.test(policyConfig)
    && (policy === zeroAddress ? policyHash === zeroHash && policyConfig === "0x" : policyHash !== zeroHash),
    "Provide matching policy terms.");
  return {
    target: getAddress(target), targetHash, ...encodeRule(fn, args, maxUnits, valuePerUnit),
    supply, maxUnits, consumable, deadline, valuePerUnit, surplusTo: getAddress(surplusRecipient),
    policy: getAddress(policy), policyHash, policyConfig,
  };
}

type Rule = Pick<NativeSpec, "selector" | "words" | "minNumber" | "maxNumber">;
function sameRule(a: Rule, b: Rule) {
  return equal(a.selector, b.selector) && a.minNumber === b.minNumber && a.maxNumber === b.maxNumber
    && a.words.length === b.words.length && a.words.every(({source, value}, i) =>
      source === b.words[i]!.source && equal(value, b.words[i]!.value));
}

/** Compare the invocation only. Independently check terms, issuer and target authority. */
export function matches(a: NativeSpec, b: NativeSpec) {
  return equal(a.target, b.target) && sameRule(a, b);
}
export function sameTerms(a: NativeSpec, b: NativeSpec) {
  const encode = (result: NativeSpec) => encodeFunctionResult({ abi: nativeActionAbi, functionName: "spec", result });
  return equal(encode(a), encode(b));
}
export function previewsAs(preview: Hex, fn: AbiFunction, args: readonly unknown[]) {
  return args.length === fn.inputs.length && equal(preview, encodeFunctionData({ abi: [fn], functionName: fn.name, args }));
}

function decode(input: AbiParameter, word: Hex) {
  check(argumentKind(input.type), "Unsupported input.");
  const [v] = decodeAbiParameters([input], word);
  return typeof v === "number" ? BigInt(v) : v as Hex | boolean | bigint;
}

// Require an exact round trip before labeling any word with a caller's ABI.
function interpret(s: NativeSpec, fn?: AbiFunction) {
  if (!fn) return;
  try {
    const args = s.words.map(({source,value}, i) => {
      if (source === 5) return number(s.minNumber, s.maxNumber);
      return source ? roles[source - 1]! : decode(fn.inputs[i]!, value);
    });
    if (sameRule(s, encodeRule(fn, args, s.maxUnits, s.valuePerUnit))) return { fn, args };
  } catch {
    // A caller-supplied declaration can be incompatible with a valid raw Action.
  }
}

function previewWords(s: NativeSpec, data: Hex, fn?: AbiFunction) {
  if (data.length !== 10 + s.words.length * 64 || !data.toLowerCase().startsWith(s.selector.toLowerCase())) return;
  const bound = new Map<number, Hex>();
  const values: string[] = [];
  for (const [i, {source, value}] of s.words.entries()) {
    const word: Hex = `0x${data.slice(10 + i * 64, 74 + i * 64)}`;
    if (!bytes(word,32)) return;
    const n = BigInt(word);
    if (source === 0 && !equal(word,value)) return;
    if (source >= 1 && source <= 3 && (n === 0n || n >= 1n << 160n)) return;
    if (source === 4 && (n === 0n || n > s.maxUnits)) return;
    if (source === 5 && (n < s.minNumber || n > s.maxNumber)) return;
    if (source) {
      const prior = bound.get(source);
      if (prior && !equal(word, prior)) return;
      bound.set(source,word);
    }
    values.push(fn ? String(decode(fn.inputs[i]!, word)) : word);
  }
  return values;
}

/** fn is an explicitly selected interface, never guessed from the selector.
 * matched reports ABI compatibility only. Preview data comes from Action.preview. */
export function describeAction(spec: NativeSpec, fn?: AbiFunction, preview?: Hex) {
  const typed = interpret(spec, fn);
  const values = preview && previewWords(spec, preview, typed?.fn);
  const slots = spec.words.map(({ source, value }, i) => {
    const input = typed?.fn.inputs[i];
    const label = sources[source] ?? "Unknown";
    const display = source === 5 ? `Number(${spec.minNumber}…${spec.maxNumber})`
      : source ? label : typed ? String(typed.args[i]) : value;
    return {name: input?.name || `Word ${i}`, type: input?.type ?? "bytes32", source: label,
      value: display, resolved: values?.[i] ?? null};
  });
  const call = (args: string[]) => `${typed?.fn.name ?? spec.selector}(${args.join(", ")})`;
  return { matched: Boolean(typed), rule: call(slots.map(slot => slot.value)),
    resolved: values ? call(values) : null, slots };
}
