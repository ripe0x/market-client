import { getAddress, isAddress, isHex, keccak256 } from "viem";
import { functionsFromAbi } from "@/lib/actionInterface";
import { CHAIN_ID } from "@/lib/env";

export async function GET(request: Request) {
  const target = new URL(request.url).searchParams.get("target") || "";
  if (![1, 11155111].includes(CHAIN_ID) || !isAddress(target)) return new Response(null, { status: 400 });
  const address = getAddress(target);
  const url =
    "https://sourcify.dev/server/v2/contract/" +
    CHAIN_ID +
    "/" +
    address +
    "?fields=abi,runtimeBytecode.onchainBytecode";
  try {
    const response = await fetch(url, {
      redirect: "error",
      headers: { "User-Agent": "Market/1.0 (+https://market.ripe.wtf/docs)" },
      signal: AbortSignal.timeout(5500),
      next: { revalidate: 3600 },
    });
    if (!response.ok) return new Response(null, { status: response.status === 404 ? 404 : 503 });
    const data = await response.json();
    const code = data.runtimeBytecode?.onchainBytecode;
    if (
      String(data.chainId) !== String(CHAIN_ID) ||
      getAddress(data.address) !== address ||
      !["exact_match", "match"].includes(data.runtimeMatch) ||
      !isHex(code) ||
      code === "0x"
    )
      return new Response(null, { status: 404 });
    return Response.json(
      { runtimeHash: keccak256(code), signatures: functionsFromAbi(data.abi) },
      { headers: { "Cache-Control": "public, max-age=3600" } },
    );
  } catch {
    return new Response(null, { status: 503 });
  }
}
