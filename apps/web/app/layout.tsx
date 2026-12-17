import type { Metadata } from "next";
import { headers } from "next/headers";
import { archivo, bigShoulders, jetBrainsMono } from "./fonts";
import { Providers } from "./providers";
import "./globals.css";

// Open Graph image URLs must be absolute. Production pins NEXT_PUBLIC_SITE_URL (netlify.toml),
// since Netlify's DEPLOY_PRIME_URL on production is the main--<site>.netlify.app address.
const site = process.env.NEXT_PUBLIC_SITE_URL || process.env.DEPLOY_PRIME_URL || process.env.URL;

export const metadata: Metadata = {
  ...(site ? { metadataBase: new URL(site) } : {}),
  title: "Market",
  description: process.env.NEXT_PUBLIC_DOCS_ONLY === "1" || process.env.NEXT_PUBLIC_MARKET_V1 === "1" ? "Buy, sell and use Ethereum Actions, including NFT delivery." : "Trade ERC721 NFTs for ETH on the Market protocol.",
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
