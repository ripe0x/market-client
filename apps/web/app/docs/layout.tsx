import { NativeFrame } from "@/components/native/NativeFrame";
import { Chrome } from "@/components/chrome";
import { NAV } from "./pages";
import { Sidebar } from "./Sidebar";
import styles from "./Docs.module.css";

export const metadata = { title: "Docs · Market" };

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  const v1 = process.env.NEXT_PUBLIC_MARKET_V1 === "1";
  const body = (
    <div className={`${v1 ? "" : "page "}gutter ${styles.shell}`}>
      <Sidebar nav={NAV} />
      {children}
    </div>
  );
  return v1 ? <NativeFrame>{body}</NativeFrame> : (
    <Chrome mobileNav={{ title: "Docs", backHref: "/" }} anyChain>{body}</Chrome>
  );
}
