import { BaseError } from "viem";

import { native } from "@market/protocol";

export const throttled = native.throttled;

export class ConfirmationUnknown extends Error {
  constructor(hash: string) {
    super("Transaction submitted. We couldn’t confirm it yet. Check your wallet before sending again. " + hash);
  }
}

export function rpcMessage(error: unknown, fallback: string) {
  if (throttled(error)) return "The network is busy. If you approved a transaction, check your wallet before trying again.";
  return error instanceof BaseError ? error.shortMessage : error instanceof Error ? error.message : fallback;
}
