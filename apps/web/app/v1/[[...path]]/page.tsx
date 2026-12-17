import { notFound } from "next/navigation";
import { Market } from "@/components/native/Market";

export default async function Page({ params }: { params: Promise<{ path?: string[] }> }) {
  if (process.env.NEXT_PUBLIC_MARKET_V1 !== "1") notFound();
  return <Market path={(await params).path ?? []} />;
}
