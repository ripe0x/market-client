"use client";

import { createContext, useContext, type ComponentProps } from "react";
import Link from "next/link";
import type { native } from "@market/protocol";
import { marketPath } from "@/lib/marketRelease";

export const MarketContext = createContext<native.NativeDeployment | undefined>(undefined);
export const useDeployment = () => useContext(MarketContext);
export default function MarketLink({ href, ...rest }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const deployment = useDeployment();
  return <Link {...rest} href={marketPath(deployment, href)} />;
}
