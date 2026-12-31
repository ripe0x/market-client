import { ImageResponse } from "next/og";
import { loadMedia } from "@/server/media";
import { sharedAction } from "@/server/share";

// The renderer reads these formats. Anything else falls back to the name and price.
const drawable = ["image/png", "image/jpeg", "image/svg+xml"];
const headers = { "Cache-Control": "public, max-age=300" };

function Card({ name, price, src }: { name: string; price: string | null; src?: string }) {
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", background: "#000", color: "#fff" }}>
      {src && <div style={{ width: 630, height: 630, display: "flex", alignItems: "center", justifyContent: "center", background: "#111" }}>
        <img src={src} width={630} height={630} style={{ objectFit: "contain" }} />
      </div>}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 56 }}>
        <svg width="56" height="56" viewBox="0 0 22 22">
          <rect x="1" y="1" width="20" height="20" fill="none" stroke="#fff" strokeWidth="2" />
          <line x1="1" y1="21" x2="21" y2="1" stroke="#fff" strokeWidth="2" />
        </svg>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: src ? 52 : 80, lineHeight: 1.05, wordBreak: "break-word" }}>
            {name.length > 70 ? name.slice(0, 69) + "…" : name}
          </div>
          {price && <div style={{ fontSize: 40, marginTop: 24, color: "#aaa" }}>{price}</div>}
        </div>
      </div>
    </div>
  );
}

/** GET /api/share/<version>/action/<id>: the preview image for one listing. */
export async function GET(_: Request, context: { params: Promise<{ path: string[] }> }) {
  let shared;
  try {
    shared = sharedAction((await context.params).path);
  } catch {
    // An unknown version.
  }
  if (!shared) return new Response(null, { status: 404 });
  const item = await shared.load();
  if (!item) return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  const media = item.image ? await loadMedia(item.image).catch(() => 502) : 502;
  const src = typeof media !== "number" && drawable.includes(media.type)
    ? "data:" + media.type + ";base64," + Buffer.from(media.body).toString("base64") : undefined;
  const draw = async (art?: string) => {
    const image = new ImageResponse(<Card name={item.name} price={item.price} src={art} />, { width: 1200, height: 630 });
    return new Response(await image.arrayBuffer(), { headers: { ...headers, "Content-Type": "image/png" } });
  };
  // Artwork comes from strangers. If it can't be drawn, the name and price still can.
  return draw(src).catch(() => draw());
}
