import { NativeFrame } from "@/components/native/NativeFrame";
import { NAV } from "./pages";
import { Sidebar } from "./Sidebar";
import styles from "./Docs.module.css";

export const metadata = { title: "Market V1 developer documentation" };

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  const useFrame = process.env.NEXT_PUBLIC_DOCS_ONLY === "1" || process.env.NEXT_PUBLIC_MARKET_V1 === "1";
  const body = (
    <div className={`gutter ${styles.shell}`}>
      <Sidebar nav={NAV} />
      {children}
    </div>
  );
  return useFrame ? <NativeFrame>{body}</NativeFrame> : <main className="page">{body}</main>;
}
