import { native } from "@market/protocol";
import { parseAbi, toFunctionSelector, isAddressEqual, type Address, type PublicClient } from "viem";
import { readFeeRole } from "@/lib/feeRoles";
import { releaseManifest } from "@/lib/marketRelease";
import { throttled } from "@/lib/rpcError";
import { deliveryNftId } from "./receiptSource";

type Reader = { pub: PublicClient; d: native.NativeDeployment; account?: Address };

export async function readDetail({ pub, d, account }: Reader, id: bigint) {
  const state = await native.inspectNativeAction(pub, d, id, account);
  const { action, spec, blockNumber } = state;
  const nftId = deliveryNftId(d, spec);
  const withdrawal =
    spec.selector === toFunctionSelector("withdraw(address,uint256)") &&
    spec.words.length === 2 &&
    spec.words[0]?.source === 3 &&
    spec.words[1]?.source === 5 &&
    isAddressEqual(spec.target, await native.paymentsAddress(pub, d, blockNumber));
  const [ownAsk, ownBid, surplus, custody, availableCredit, role, clockOffset] = await Promise.all([
    account && native.nativeOrderAt(pub, d, id, "ask", account, blockNumber),
    account && native.nativeOrderAt(pub, d, id, "bid", account, blockNumber),
    pub.getBalance({ address: action, blockNumber }),
    nftId !== undefined &&
      state.live &&
      pub
        .readContract({
          address: spec.policy,
          abi: native.nativeNftPolicyAbi,
          functionName: "actionForToken",
          args: [spec.target, nftId],
          blockNumber,
        })
        .then((current) => current === id)
        .catch(error => {
            if (throttled(error)) throw error;
            return false;
          }),
    withdrawal
      ? pub.readContract({
          address: spec.target,
          abi: native.nativePaymentsAbi,
          functionName: "creditOf",
          args: [action],
          blockNumber,
        })
      : undefined,
    readFeeRole(pub, state, releaseManifest(d)?.contracts),
    state.live && spec.deadline
      ? pub.getBlock({ blockNumber })
          .then(block => Number(block.timestamp) - Math.floor(Date.now() / 1000))
          .catch(() => undefined)
      : undefined,
  ]);
  if (role?.name === "Income" && availableCredit === undefined)
    throw new Error("Income is not bound to the Market payments contract.");
  return { ...state, nftId, ownAsk, ownBid, surplus, custody, availableCredit, role, clockOffset };
}

// The item page warns before anyone connects. It never carries this result into a signing flow.
export async function readUseTest({ pub, d }: Reader, id: bigint) {
  return native.testNativePurchase(pub, d, await native.inspectNativeAction(pub, d, id));
}

export async function readArtwork({ pub, d }: Reader, id: bigint) {
  const uri = await pub.readContract({
    address: d.market,
    abi: parseAbi(["function uri(uint256) view returns (string)"]),
    functionName: "uri",
    args: [id],
  });
  const prefix = "data:application/json;base64,";
  if (!uri.startsWith(prefix)) return null;
  const bytes = Uint8Array.from(atob(uri.slice(prefix.length)), c => c.charCodeAt(0));
  const image = JSON.parse(new TextDecoder().decode(bytes)).image;
  return typeof image === "string" && /^data:image\/svg\+xml;base64,[a-zA-Z0-9+/]+=*$/.test(image)
    ? image
    : null;
}

export async function readSource({ pub, d }: Reader, id: bigint) {
  const blockNumber = await native.nativeBlock(pub, d);
  const address = await native.knownAction(pub, d, id, blockNumber);
  const action = { address, abi: native.nativeActionAbi, blockNumber } as const;
  const [[name, description], spec] = await Promise.all([
    pub.readContract({ ...action, functionName: "actionText" }),
    pub.readContract({ ...action, functionName: "spec" }),
  ]);
  if (name) native.validateActionText({ name, description });
  const nftId = deliveryNftId(d, spec);
  return {
    text: name ? { name, description } : null,
    nft: nftId === undefined ? null : { collection: spec.target, id: String(nftId) },
  };
}
