"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./Docs.module.css";

export type NavGroup = { group: string; items: { href: string; title: string }[] };

export function Sidebar({ nav }: { nav: NavGroup[] }) {
  const path = usePathname();
  const list = (
    <nav aria-label="Documentation">
      {nav.map((g) => (
        <div key={g.group} className={styles.navGroup}>
          <div className={styles.navLabel}>{g.group}</div>
          {g.items.map((i) => (
            <Link
              key={i.href}
              href={i.href}
              className={styles.navItem}
              aria-current={path === i.href ? "page" : undefined}
            >
              {i.title}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
  const current = nav.flatMap((g) => g.items).find((i) => i.href === path)?.title ?? "Docs";
  return (
    <>
      <aside className={styles.sidebar}>{list}</aside>
      <details className={styles.mobileNav} key={path}>
        <summary>{current}</summary>
        {list}
      </details>
    </>
  );
}
