import Link from "./MarketLink";
import { Hero } from "@/components/ui";
import s from "./Market.module.css";
import styles from "./Discovery.module.css";

export function Help() {
  return <>
    <Hero><h1 className={s.title}>How it works</h1></Hero>
    <div className={styles.guide}>
      <h2>Buy an NFT</h2>
      <p>Choose <b>Buy NFT</b> to receive it in the same transaction. If delivery fails, the purchase also fails. You may still pay gas.</p>
      <h2>Buy an Action</h2>
      <p>An Action lets its holder make a specific call to a contract. Check what you can choose, who receives the result and what it costs to use. The creator writes the description, and resellers can’t change it.</p>
      <p>Choose <b>Buy and use</b> to do both together. If you buy and hold instead, you can use or resell later, subject to availability and expiry. If a later use fails, you keep it, but the purchase isn’t refunded.</p>
      <h2>Make an offer</h2>
      <p>Your ETH is held until the offer fills or you cancel it. If your offer for an NFT fills, collect it from <Link href="/yours">Yours</Link>. Cancel unfilled offers, including expired ones, to release the ETH to your Market balance.</p>
      <h2>Sell</h2>
      <p>Choose an NFT or Action you own, or <Link href="/sell?tab=new">define a new Action</Link>. The Action calls from its own address. If it needs permission or funding, create it without listing, set it up and then list it from Yours.</p>
      <p>Listing an NFT places it in custody. Removing the listing leaves it there. Choose <b>Return NFT to wallet</b> while listed to retrieve it and remove the listing together.</p>
      <h2>Get paid</h2>
      <p>Sale proceeds and released offers appear as available credit. Withdraw from <Link href="/yours">Yours</Link> to receive ETH in your wallet. Collectible receipts in History are optional.</p>
      <Link href="/docs">Developer documentation ↗</Link>
    </div>
  </>;
}
