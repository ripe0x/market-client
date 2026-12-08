import { collectionImage } from "@/server/nft";
import { getAddress, isAddress } from "viem";

/** GET /api/nfts/collection?nft= → { image } with image routed through /api/media. */
export async function GET(req: Request) {
  const nft = new URL(req.url).searchParams.get("nft") ?? "";
  if (!isAddress(nft)) return Response.json({ error: "bad address" }, { status: 400 });
  const image = await collectionImage(getAddress(nft));
  return Response.json(
    { image: image ? `/api/media?src=${encodeURIComponent(image)}` : null },
    { headers: { "Cache-Control": "public, max-age=3600" } },
  );
}
