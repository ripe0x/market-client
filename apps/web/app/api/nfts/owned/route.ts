import { ownedTokens } from "@/server/nft";
import { getAddress, isAddress } from "viem";

/** GET /api/nfts/owned?owner=&collection=… → ERC721s the wallet holds (escrowed ones excluded). */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const owner = q.get("owner") ?? "";
  const addresses = q.getAll("collection");
  if (!isAddress(owner) || addresses.length > 50 || addresses.some((address) => !isAddress(address)) ||
      (!process.env.ALCHEMY_API_KEY && !addresses.length)) {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const collections = [...new Set(addresses.map((address) => getAddress(address)))];
  let items;
  try {
    items = await ownedTokens(getAddress(owner), collections);
  } catch {
    // Keep provider URLs and keys out of logs and responses.
    return Response.json({ error: "holdings unavailable" }, { status: 502 });
  }
  return Response.json(
    items.map((t) => ({ ...t, image: t.image ? `/api/media?src=${encodeURIComponent(t.image)}` : null })),
    { headers: { "Cache-Control": "private, max-age=15" } },
  );
}
