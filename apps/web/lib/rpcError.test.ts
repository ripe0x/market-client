import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createPublicClient, createWalletClient, custom, encodeErrorResult, http, parseAbi, parseEther, type Hex,
} from "viem";
import { mainnet } from "viem/chains";
import { ConfirmationUnknown, readMessage, refusedBeforeSending, rpcMessage, SubmissionUnknown } from "./rpcError";

const account = "0x1111111111111111111111111111111111111111";
const to = "0x2222222222222222222222222222222222222222";
const abi = parseAbi([
  "function quoteBuy(uint256 id) view returns (uint256)",
  "error StaleOrder()",
  "error ERC1155InvalidReceiver(address receiver)",
]);
// The app's own ABI declares no errors, so decoding must work from the returned bytes.
const reads = parseAbi(["function quoteBuy(uint256 id) view returns (uint256)"]);

beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// Only failures are simulated. viem builds the same error objects the app receives.
async function nodeFailure(error: { code: number; message: string; data?: Hex }) {
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) =>
    Response.json({ jsonrpc: "2.0", id: JSON.parse(String(init.body)).id, error }));
  const pub = createPublicClient({ chain: mainnet, transport: http("https://node.invalid", { retryCount: 0 }) });
  const failed = (p: Promise<unknown>) => p.then(() => { throw new Error("Expected a failure"); }, (e: unknown) => e);
  return {
    call: await failed(pub.call({ account, to, data: "0x12345678" })),
    estimate: await failed(pub.estimateGas({ account, to, value: parseEther("50000") })),
    read: await failed(pub.readContract({ address: to, abi: reads, functionName: "quoteBuy", args: [1n] })),
  };
}

async function walletFailure(error: { code: number; message: string }) {
  const wallet = createWalletClient({
    account, chain: mainnet,
    transport: custom({ request: async () => { throw Object.assign(new Error(error.message), { code: error.code }); } }, { retryCount: 0 }),
  });
  return wallet.sendTransaction({ to, value: 1n, chain: null }).then(() => { throw new Error("Expected a failure"); }, (e: unknown) => e);
}

it("explains contract errors from every read, simulation and estimate path", async () => {
  const stale = await nodeFailure({ code: 3, message: "execution reverted", data: encodeErrorResult({ abi, errorName: "StaleOrder" }) });
  for (const error of Object.values(stale))
    expect(rpcMessage(error, "Couldn’t prepare this transaction.")).toBe("This listing or offer changed. Review it again.");
  const receiver = await nodeFailure({ code: 3, message: "execution reverted",
    data: encodeErrorResult({ abi, errorName: "ERC1155InvalidReceiver", args: [to] }) });
  expect(rpcMessage(receiver.call, "")).toBe("This wallet or recipient can’t receive Actions. Use another.");
});

it("never shows library or node text", async () => {
  const cases = [
    { code: 3, message: "execution reverted", data: "0x" },
    { code: 3, message: "execution reverted", data: "0xdeadbeef" },
    { code: -32000, message: "execution reverted" },
    { code: -32001, message: "resource not found" },
    { code: -32603, message: "internal error" },
  ] as const;
  for (const failure of cases) for (const error of Object.values(await nodeFailure(failure))) {
    const text = rpcMessage(error, "Couldn’t prepare this transaction.");
    expect([
      "This would currently fail, so it wasn’t sent.", "Couldn’t prepare this transaction. Try again.",
    ]).toContain(text);
    expect(readMessage(error, "Couldn’t load this Action.")).toBe("Couldn’t load this Action.");
  }
});

it("distinguishes missing funds from a failed call", async () => {
  const { estimate } = await nodeFailure({ code: -32000, message: "insufficient funds for gas * price + value" });
  expect(rpcMessage(estimate, "")).toBe("Not enough ETH for this and gas.");
});

it("treats only a clear refusal as safe to retry", async () => {
  const declined = await walletFailure({ code: 4001, message: "User rejected the request." });
  expect(rpcMessage(declined, "")).toBe("Canceled in your wallet.");
  expect(refusedBeforeSending(declined)).toBe(true);
  // The wallet may have broadcast before these.
  for (const failure of [{ code: -32603, message: "Internal error" }, { code: 429, message: "Too many requests" }])
    expect(refusedBeforeSending(await walletFailure(failure))).toBe(false);
});

it("keeps the recovery instruction when the result is unknown", () => {
  expect(rpcMessage(new ConfirmationUnknown("0xabc"), "x")).toContain("Check your wallet before sending again. 0xabc");
  expect(rpcMessage(new SubmissionUnknown(), "x")).toContain("Check it before trying again.");
  expect(rpcMessage(new Error("Enter a price above zero."), "x")).toBe("Enter a price above zero.");
});

it("says a busy network is safe to retry when nothing was sent", () => {
  const busy = Object.assign(new Error("slow down"), { status: 429 });
  expect(rpcMessage(busy, "x")).toBe("The network is busy. Try again in a moment.");
  expect(rpcMessage(new SubmissionUnknown(), "x")).toContain("Check it before trying again.");
  expect(readMessage(busy, "x")).toBe("The network is busy. Try again in a moment.");
});
