import { erc721Abi } from "@market/protocol";
import { client, collectionImage } from "@/server/nft";
import { getAddress, isAddress } from "viem";

/** GET /api/nfts/collection?nft= → { name, image } with image routed through /api/media. */
export async function GET(req: Request) {
  const nft = new URL(req.url).searchParams.get("nft") ?? "";
  if (!isAddress(nft)) return Response.json({ error: "bad address" }, { status: 400 });
  const address = getAddress(nft);
  const [image, name] = await Promise.all([
    collectionImage(address),
    client.readContract({ address, abi: erc721Abi, functionName: "name" }).catch(() => null),
  ]);
  return Response.json(
    { name: name?.trim().slice(0, 120) || null, image: image ? `/api/media?src=${encodeURIComponent(image)}` : null },
    { headers: { "Cache-Control": "public, max-age=3600, s-maxage=3600" } },
  );
}
