import Link from "next/link";
import { Logo } from "@/components/ui/Logo";
import { NAV } from "./pages";
import { Sidebar } from "./Sidebar";
import styles from "./Docs.module.css";

export const metadata = { title: "Market V1 developer documentation" };

export default function DocsLayout({ children }: { children: React.ReactNode }) {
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
