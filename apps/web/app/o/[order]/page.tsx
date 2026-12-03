import { getAddress, isAddress } from "viem";
import { notFound } from "next/navigation";
import { Chrome } from "@/components/chrome";
import { OrderView } from "@/components/views/OrderView";

// Any order, recognised action or not (design pass decision 4).
export default async function Page({ params }: { params: Promise<{ order: string }> }) {
  const { order } = await params;
  if (!isAddress(order)) notFound();
  return (
    <Chrome mobileNav={{ title: "Order", backHref: "/yours" }}>
      <div className="page gutter">
        <OrderView key={order.toLowerCase()} address={getAddress(order)} />
      </div>
    </Chrome>
  );
}
