import { actions, type native } from "@market/protocol";
import { parseAbiItem, toFunctionSelector, type AbiFunction } from "viem";

export function declaration(text: string): AbiFunction | undefined {
  if (!text.trim() || text.length > 4096) return;
  try {
    const item = parseAbiItem(text.trim());
    if (item.type === "function") return item;
  } catch {
    // Incomplete input is normal while editing.
  }
}

export function supported(fn?: AbiFunction): fn is AbiFunction {
  return !!fn && fn.inputs.length <= 8 && fn.inputs.every(({ type }) => actions.argumentKind(type));
}

const identifier = /^[a-zA-Z_$][a-zA-Z_$0-9]{0,127}$/;

// Keep overloads distinct. Never interpolate arbitrary ABI strings into a declaration.
export function functionsFromAbi(value: unknown) {
  if (!Array.isArray(value) || value.length > 4096) throw new Error("Expected a JSON ABI array.");
  const functions = new Set<string>();
  for (const item of value) {
    if (
      item?.type !== "function" ||
      typeof item.name !== "string" ||
      !identifier.test(item.name) ||
      !Array.isArray(item.inputs) ||
      item.inputs.length > 8 ||
      !["payable", "nonpayable", "view", "pure"].includes(item.stateMutability)
    )
      continue;
    const inputs: string[] = [];
    for (const param of item.inputs) {
      if (typeof param?.type !== "string" || !actions.argumentKind(param.type)) break;
      const name = typeof param.name === "string" && identifier.test(param.name) ? " " + param.name : "";
      inputs.push(param.type + name);
    }
    if (inputs.length !== item.inputs.length) continue;
    const suffix = item.stateMutability === "nonpayable" ? "" : " " + item.stateMutability;
    const signature = "function " + item.name + "(" + inputs.join(", ") + ")" + suffix;
    if (supported(declaration(signature))) functions.add(signature);
  }
  return [...functions].sort();
}

export function matchingSignature(spec: native.NativeSpec, signatures: string[]) {
  const matches = signatures.filter((signature) => {
    const fn = declaration(signature);
    return (
      supported(fn) && toFunctionSelector(fn) === spec.selector && actions.describeAction(spec, fn).matched
    );
  });
  return matches.length === 1 ? matches[0] : undefined;
}

export function controls(spec: native.NativeSpec, signature: string) {
  const call = actions.describeAction(spec, declaration(signature));
  const names = (source: string) => call.slots.filter((slot) => slot.source === source);
  const [number] = names("Number");
  return {
    ...call,
    number,
    beneficiaries: names("Beneficiary"),
    units: names("Units"),
    label: (source: string, fallback: string) => {
      const fields = names(source);
      return call.matched && fields.length
        ? fallback + " · " + fields.map((s) => s.name).join(", ")
        : fallback;
    },
  };
}
