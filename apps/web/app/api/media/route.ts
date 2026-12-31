import { loadMedia, MEDIA_HEADERS } from "@/server/media";

/** GET /api/media?src=<url or data URI>: token media through one controlled origin. */
export async function GET(req: Request) {
  const media = await loadMedia(new URL(req.url).searchParams.get("src") ?? "");
  if (typeof media === "number") return new Response(null, { status: media });
  return new Response(media.body, { headers: { ...MEDIA_HEADERS, "Content-Type": media.type } });
}
