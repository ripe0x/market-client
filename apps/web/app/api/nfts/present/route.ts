import { presentTokens } from "@/server/nft";
import { getAddress, isAddress, type Address } from "viem";

/** GET /api/nfts/present?owner=&collection=… → tokens the wallet sent to a not-yet-live order. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const owner = q.get("owner") ?? "";
  const collections = q.getAll("collection").filter((a) => isAddress(a)).map((a) => getAddress(a)) as Address[];
  if (!isAddress(owner) || collections.length === 0 || collections.length > 50) return Response.json({ error: "bad request" }, { status: 400 });
  try {
    const items = await presentTokens(getAddress(owner), collections);
    return Response.json(
      items.map((t) => ({ ...t, spec: { ...t.spec, deadline: t.spec.deadline.toString() }, image: t.image ? `/api/media?src=${encodeURIComponent(t.image)}` : null })),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    console.error("presentTokens failed", (e as { shortMessage?: string }).shortMessage ?? e);
    return Response.json({ error: "unavailable" }, { status: 502 });
  }
}
