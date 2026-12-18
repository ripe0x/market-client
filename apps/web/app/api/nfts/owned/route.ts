import { ownedFromTransfers, ownedTokens, transfers } from "@/server/nft";
import { getAddress, isAddress } from "viem";

/** GET /api/nfts/owned?owner=&collection=… → ERC721s the wallet holds (escrowed ones excluded). */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const owner = q.get("owner") ?? "";
  const addresses = q.getAll("collection");
  const wallet = process.env.NEXT_PUBLIC_CHAIN_ID === "11155111" && addresses.length === 0;
  const before = q.get("before");
  if ((before !== null && (!wallet || !/^[1-9]\d{0,9}$/.test(before))) ||
      !isAddress(owner) || addresses.length > 50 || addresses.some((address) => !isAddress(address)) ||
      (!wallet && !process.env.ALCHEMY_API_KEY && !addresses.length)) {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const collections = [...new Set(addresses.map((address) => getAddress(address)))];
  const headers = new Headers({ "Cache-Control": "private, max-age=15" });
  let items;
  try {
    if (wallet) {
      const { found, next } = await transfers(getAddress(owner), [], before ? BigInt(before) : undefined);
      if (next) headers.set("X-Market-Before", String(next));
      items = await ownedFromTransfers(getAddress(owner), found);
    } else {
      items = await ownedTokens(getAddress(owner), collections);
    }
  } catch {
    // Keep provider URLs and keys out of logs and responses.
    return Response.json({ error: "holdings unavailable" }, { status: 502 });
  }
  return Response.json(
    items.map((t) => ({ ...t, image: t.image ? `/api/media?src=${encodeURIComponent(t.image)}` : null })),
    { headers },
  );
}
