import { NativeFrame } from "@/components/native/NativeFrame";
import Link from "next/link";
import { Logo } from "@/components/ui/Logo";
import { NAV } from "./pages";
import { Sidebar } from "./Sidebar";
import styles from "./Docs.module.css";

export const metadata = { title: "Market V1 developer documentation" };

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  if (process.env.NEXT_PUBLIC_MARKET_V1 === "1" && process.env.NEXT_PUBLIC_DOCS_ONLY !== "1")
    return (
      <NativeFrame>
        <div className={`gutter ${styles.shell}`}>
          <Sidebar nav={NAV} />
          {children}
        </div>
      </NativeFrame>
    );
  return (
    <>
      <header className={styles.header}>
        <Logo />
        <Link href="/docs/deployments">Sepolia contracts</Link>
      </header>
      <main className={`page gutter ${styles.shell}`}>
        <Sidebar nav={NAV} />
        {children}
      </main>
    </>
  );
}
