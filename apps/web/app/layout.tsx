import type { Metadata } from "next";
import { headers } from "next/headers";
import { archivo, bigShoulders, jetBrainsMono } from "./fonts";
import { Providers } from "./providers";
import "./globals.css";

// Open Graph image URLs must be absolute. Production pins NEXT_PUBLIC_SITE_URL (netlify.toml),
// since Netlify's DEPLOY_PRIME_URL on production is the main--<site>.netlify.app address.
const site = process.env.NEXT_PUBLIC_SITE_URL || process.env.DEPLOY_PRIME_URL || process.env.URL;

const name = process.env.NEXT_PUBLIC_CHAIN_ID === "11155111" ? "Market · Sepolia" : "Market";
export const metadata: Metadata = {
  ...(site ? { metadataBase: new URL(site) } : {}),
  title: name,
  ...(process.env.NEXT_PUBLIC_CHAIN_ID === "11155111" ? { robots: { index: false, follow: false } } : {}),
  description: process.env.NEXT_PUBLIC_DOCS_ONLY === "1" ? "Market developer guides, contract reference and addresses." : "Buy and sell NFTs and Actions on Ethereum.",
  twitter: { card: "summary_large_image" },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The nonce set in middleware; passed to Providers so wagmi/RainbowKit style/script tags carry it.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" className={`${archivo.variable} ${jetBrainsMono.variable} ${bigShoulders.variable}`}>
      <body>
        {process.env.NEXT_PUBLIC_DOCS_ONLY === "1" ? children : <Providers nonce={nonce}>{children}</Providers>}
      </body>
    </html>
  );
}
