import { ownedTokens, validPageKey } from "@/server/nft";
import { getAddress, isAddress } from "viem";

/** GET /api/nfts/owned?owner=&collection=… → ERC721 candidates for listing review. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const owner = q.get("owner") ?? "";
  const addresses = q.getAll("collection");
  const wallet = ["1", "11155111"].includes(process.env.NEXT_PUBLIC_CHAIN_ID ?? "") && addresses.length === 0;
  const before = q.get("before");
  const pageKey = q.get("pageKey");
  if ((pageKey !== null && (!wallet || before !== null || !validPageKey(pageKey))) ||
      (before !== null && (!wallet || !/^[1-9]\d{0,9}$/.test(before))) ||
      !isAddress(owner) || addresses.length > 50 || addresses.some((address) => !isAddress(address)) ||
      (!wallet && !process.env.ALCHEMY_API_KEY && !addresses.length)) {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const collections = [...new Set(addresses.map((address) => getAddress(address)))];
  const headers = new Headers({ "Cache-Control": "private, max-age=15" });
  let items;
  try {
    const page = await ownedTokens(getAddress(owner), collections, before ? BigInt(before) : undefined, pageKey ?? undefined);
    if (wallet && page.before) headers.set("X-Market-Before", String(page.before));
    if (wallet && page.pageKey) headers.set("X-Market-Page-Key", page.pageKey);
    if (wallet && page.fromTransfers) headers.set("X-Market-Discovery", "transfers");
    items = page.items;
  } catch {
    // Keep provider URLs and keys out of logs and responses.
    return Response.json({ error: "holdings unavailable" }, { status: 502 });
  }
  return Response.json(
    items.map((t) => ({ ...t, image: t.image ? `/api/media?src=${encodeURIComponent(t.image)}` : null })),
    { headers },
  );
}
