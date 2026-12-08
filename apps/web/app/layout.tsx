import type { Metadata } from "next";
import { headers } from "next/headers";
import { archivo, bigShoulders, jetBrainsMono } from "./fonts";
import { Providers } from "./providers";
import "./globals.css";

// Netlify sets URL (production) and DEPLOY_PRIME_URL (branch deploys) at build; Open Graph
// image URLs must be absolute.
const site = process.env.DEPLOY_PRIME_URL || process.env.URL;

export const metadata: Metadata = {
  ...(site ? { metadataBase: new URL(site) } : {}),
  title: "Market",
  description: "Trade ERC721 NFTs for ETH on the Market protocol.",
  twitter: { card: "summary_large_image" },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The nonce set in middleware; passed to Providers so wagmi/RainbowKit style/script tags carry it.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" className={`${archivo.variable} ${jetBrainsMono.variable} ${bigShoulders.variable}`}>
      <body>
        <Providers nonce={nonce}>{children}</Providers>
      </body>
    </html>
  );
}
