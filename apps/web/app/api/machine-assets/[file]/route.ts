import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

// Read only the original sketch and its seven public inputs from a local TBAM checkout.
export async function GET(request: Request, { params }: { params: Promise<{ file: string }> }) {
  const root = process.env.TBAM_PUBLIC_DIR;
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.NEXT_PUBLIC_CHAIN_ID !== "31337" ||
    !root ||
    request.headers.get("host") !== "127.0.0.1:3147"
  )
    return new Response(null, { status: 404 });
  const { file } = await params;
  // The optional local rendering pass writes these once, outside the web root.
  if (process.env.MACHINE_MANIFEST && /^0x[a-f0-9]{64}-0x[a-f0-9]{64}\.png$/.test(file)) {
    const path = join(dirname(process.env.MACHINE_MANIFEST), "frames", file);
    const png = await readFile(/* turbopackIgnore: true */ path).catch(() => null);
    if (!png) return new Response(null, { status: 204 });
    return new Response(new Uint8Array(png), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "private, max-age=300",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  }
  const paths = new Map<string, readonly [string, string]>([
    ["sketch-worker.js", ["sketch-worker.js", "text/javascript"]],
    ["monroe-portrait.jpg", ["assets/monroe-portrait.jpg", "image/jpeg"]],
    ...["1-face", "2-collar", "3-eye-shadow", "4-hair", "5-lips", "6-beauty-mark"].map(
      (name) => [name + ".svg", ["assets/layers-mid/" + name + ".svg", "image/svg+xml"]] as const,
    ),
  ] as const);
  const item = paths.get(file);
  if (!item) return new Response(null, { status: 404 });
  const bytes = await readFile(/* turbopackIgnore: true */ join(root, item[0]));
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": item[1],
      "Cross-Origin-Resource-Policy": "same-origin",
      "Cache-Control": "private, max-age=300",
    },
  });
}
