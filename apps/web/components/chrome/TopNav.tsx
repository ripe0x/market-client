"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/lib/cx";
import styles from "./Chrome.module.css";

const LINKS = [
  { href: "/", label: "Listings", active: (p: string) => p === "/" },
  { href: "/sell", label: "Sell", active: (p: string) => p.startsWith("/sell") },
];

export function TopNav() {
  const path = usePathname();
  return LINKS.map((l) => (
    <Link
      key={l.href}
      href={l.href}
      className={cx(styles.navLink, l.active(path) && styles.navActive)}
      aria-current={l.active(path) ? "page" : undefined}
    >
      {l.label}
    </Link>
  ));
}
