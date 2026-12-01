import { Chrome } from "@/components/chrome";
import { IssuePurchaseView } from "@/components/views/IssuePurchaseView";
export default function Page() { return <Chrome mobileNav={{ title: "New fixed-price purchase", backHref: "/purchases" }}><div className="page gutter"><IssuePurchaseView /></div></Chrome>; }
