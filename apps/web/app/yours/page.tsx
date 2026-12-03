import { Chrome } from "@/components/chrome";
import { YoursView } from "@/components/views/YoursView";

// The Ledger: waiting for you first, then everything yours by kind.
export default function Page() {
  return (
    <Chrome mobileNav={{ title: "Yours", backHref: "/" }}>
      <div className="page">
        <YoursView />
      </div>
    </Chrome>
  );
}
