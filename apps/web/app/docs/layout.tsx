import { Chrome } from "@/components/chrome";
import { NAV } from "./pages";
import { Sidebar } from "./Sidebar";
import styles from "./Docs.module.css";

export const metadata = { title: "Docs · Market" };

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <Chrome mobileNav={{ title: "Docs", backHref: "/" }} anyChain>
      <div className={`page gutter ${styles.shell}`}>
        <Sidebar nav={NAV} />
        {children}
      </div>
    </Chrome>
  );
}
