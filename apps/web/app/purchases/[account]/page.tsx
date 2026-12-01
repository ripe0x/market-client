import { getAddress, isAddress } from "viem";
import { notFound } from "next/navigation";
import { Chrome } from "@/components/chrome";
import { PurchaseDetailView } from "@/components/views/PurchasesView";
export default async function Page({ params }: { params: Promise<{ account: string }> }) {
  const { account } = await params;
  if (!isAddress(account)) notFound();
  return <Chrome mobileNav={{ title: "Purchase", backHref: "/purchases" }}><div className="page gutter"><PurchaseDetailView key={account.toLowerCase()} account={getAddress(account)} /></div></Chrome>;
}
