import { native } from "@market/protocol";
import { isAddress, isAddressEqual, maxUint256, zeroAddress } from "viem";
import { readArtwork, readDetail, readSource, readUseTest } from "@/components/native/readViews";
import { releaseManifest } from "@/lib/marketRelease";
import { ethereumClient as pub, ethereumDeployment } from "@/server/ethereum";

const firstReceipt = 1n << 160n;
const address = (s: string) => isAddress(s) && s !== zeroAddress;
const uint = (s: string) => /^(0|[1-9]\d{0,77})$/.test(s) && BigInt(s) <= maxUint256;

// Each URL selects one bounded Market query, never raw RPC or a call target.
function lookup(d: native.NativeDeployment, kind: string, key: string, params: URLSearchParams) {
  const ctx = { pub, d };
  const field = kind === "action" || kind === "receipt" ? "account"
    : kind === "nft" ? "token" : kind === "ask" || kind === "bid" ? "cursor" : undefined;
  if (params.size > 1 || (params.size && (!field || !params.has(field)))) return;
  if (kind === "credit" || kind === "nft") {
    if (!isAddress(key) || key === zeroAddress) return;
    const owner = key;
    if (kind === "credit") return async () => {
      const current = await native.inspectNativeCredits(pub, d, owner);
      const payments = releaseManifest(d)?.contracts.Payments;
      if (!payments || !isAddressEqual(current.payments, payments.address as `0x${string}`))
        throw new Error("Unexpected Payments contract.");
      const action = await native.registeredAction(pub, d, owner, current.blockNumber);
      return { ...current, action, earlier: false };
    };
    const token = params.get("token");
    if (token && uint(token)) return () => native.discoverNativeNFT(pub, d, owner, BigInt(token));
    return;
  }
  if (!uint(key) || key === "0") return;
  const id = BigInt(key);
  const viewer = params.get("account");
  if (viewer !== null && !address(viewer)) return;
  const account = viewer && isAddress(viewer) ? viewer : undefined;
  if (kind === "receipt")
    return id >= firstReceipt ? () => native.inspectNativeReceipt(pub, d, id, account) : undefined;
  if (id >= firstReceipt) return;
  if (kind === "action") return () => readDetail({ ...ctx, account }, id);
  if (kind === "source") return () => readSource(ctx, id);
  if (kind === "test") return () => readUseTest(ctx, id);
  if (kind === "art") return () => readArtwork(ctx, id);
  if (kind === "ask" || kind === "bid") {
    const cursor = params.get("cursor") ?? "0";
    if (uint(cursor)) return () => native.nativeOrders(pub, d, id, kind, BigInt(cursor));
  }
}

// Reuse short-lived results in a warm function. Never retain errors or allow
// unbounded parallel misses. Cache only address-independent paths at the CDN.
const cache = new Map<string, { until: number; json: string }>();
const pending = new Map<string, Promise<string>>();
const unavailable = () => new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request, context: { params: Promise<{ kind: string; id: string }> }) {
  const d = ethereumDeployment;
  if (!d) return new Response(null, { status: 404 });
  const { kind, id } = await context.params;
  const { searchParams } = new URL(req.url);
  const read = lookup(d, kind, id, searchParams);
  if (!read) return new Response(null, { status: 400 });
  const path = kind + "/" + id + (searchParams.size ? "?" + searchParams : "");
  const shared = !searchParams.size && kind !== "credit";
  const ttl = kind === "source" ? 120 : kind === "test" ? 60 : kind === "art" ? 45 : 5;
  const cached = cache.get(path);
  let json = cached && cached.until > Date.now() ? cached.json : undefined;
  if (!json) {
    let active = pending.get(path);
    if (!active) {
      if (pending.size >= 32) return unavailable();
      active = read().then(value => {
        const body = JSON.stringify({ chainId: d.chainId, market: d.market, path, value },
          (_, v) => typeof v === "bigint" ? { $bigint: String(v) } : v);
        if (body.length <= 128_000) {
          if (cache.size >= 128) cache.delete(cache.keys().next().value!);
          cache.set(path, { json: body, until: Date.now() + ttl * 1000 });
        }
        return body;
      }).finally(() => pending.delete(path));
      pending.set(path, active);
    }
    try {
      json = await active;
    } catch (error) {
      if (error instanceof Error && ["Unknown receipt.", "This ID is not a canonical action."].includes(error.message))
        return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
      return unavailable();
    }
  }
  return new Response(json, { headers: {
    "Content-Type": "application/json", "Cache-Control": "private, no-store",
    ...(shared ? { "Netlify-CDN-Cache-Control": "public, s-maxage=" + ttl } : {}),
  } });
}
