import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Market } from "@/components/native/Market";
import { sharedAction } from "@/server/share";

const site = process.env.NEXT_PUBLIC_CHAIN_ID === "11155111" ? "Market · Sepolia" : "Market";
const titles: Record<string, string> = {
  offers: "Offers", collections: "Collections", activity: "Activity", sell: "Sell", create: "New Action",
  account: "Account", yours: "Account", positions: "Account", help: "About Market", faq: "About Market", search: "Search",
  receipt: "Receipt", prints: "Test NFTs", c: "Collection", a: "Account", lookup: "Search",
};
type Props = { params: Promise<{ path?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const path = (await params).path ?? [];
  let shared;
  try {
    shared = sharedAction(path);
  } catch {
    return {}; // The page explains an unavailable version.
  }
  const route = path.find(part => !/^\d+\.\d+(?:\.\d+)?$/.test(part)) ?? "";
  if (!shared) return titles[route] ? { title: titles[route] + " · " + site } : {};
  const item = await shared.load();
  if (!item) return { title: "Action · " + site };
  const title = item.name + (item.price ? " · " + item.price : "");
  const description = item.detail?.slice(0, 200) ?? (item.price ? "For sale on Market." : "On Market.");
  const images = [{ url: shared.image, width: 1200, height: 630, alt: item.name }];
  return {
    title: item.name + " · " + site,
    description,
    openGraph: { title, description, images, siteName: "Market" },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

export default async function Page({ params }: Props) {
  if (process.env.NEXT_PUBLIC_MARKET_V1 !== "1") notFound();
  return <Market path={(await params).path ?? []} />;
}
