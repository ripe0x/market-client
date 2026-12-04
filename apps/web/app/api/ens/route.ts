import { isAddress, type Address } from "viem";
import { ensNames } from "@/server/ens";

/** GET /api/ens?a=0x…&a=0x… (at most 50) → { [checksummed address]: name | null }. */
export async function GET(req: Request) {
  const list = [...new Set(new URL(req.url).searchParams.getAll("a"))];
  if (list.length === 0 || list.length > 50 || !list.every((a) => isAddress(a))) {
    return Response.json({ error: "pass 1 to 50 addresses as a=" }, { status: 400 });
  }
  return Response.json(await ensNames(list as Address[]), {
    headers: { "Cache-Control": "public, max-age=3600, s-maxage=21600, stale-while-revalidate=86400" },
  });
}
