import { createPublicClient } from "viem";
import { mainnet } from "viem/chains";
import { normalize } from "viem/ens";
import { mainnetRpc } from "@/lib/env";
import { publicRpc } from "@/lib/publicRpc";

// ENS names are Ethereum records even when browsing Sepolia. No offchain lookups
// through resolver-supplied URLs. This result only opens a public profile.
const client = createPublicClient({
  chain: mainnet,
  ccipRead: false,
  transport: publicRpc(1, mainnetRpc, { timeout: 4000, retryCount: 0 }),
});

export async function GET(req: Request) {
  const input = new URL(req.url).searchParams.get("name") ?? "";
  let name: string;
  try {
    if (input.length > 128 || !/\.eth$/i.test(input)) throw new Error();
    name = normalize(input);
  } catch {
    return new Response(null, { status: 400 });
  }
  try {
    const address = await client.getEnsAddress({ name });
    return Response.json({ address }, {
      headers: { "Cache-Control": "public, max-age=60, s-maxage=300" },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
