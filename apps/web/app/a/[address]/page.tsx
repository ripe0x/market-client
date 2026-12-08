import { getAddress, isAddress } from "viem";
import { notFound } from "next/navigation";
import { Chrome } from "@/components/chrome";
import { AccountView } from "@/components/views/AccountView";

// Any address's orders and trades on this market.
export default async function Page({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  if (!isAddress(address)) notFound();
  return (
    <Chrome mobileNav={{ title: "Account", backHref: "/" }}>
      <div className="page">
        <AccountView key={address.toLowerCase()} address={getAddress(address)} />
      </div>
    </Chrome>
  );
}
