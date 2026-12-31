import Link from "./MarketLink";
import { Hero } from "@/components/ui";
import s from "./Market.module.css";
import styles from "./Discovery.module.css";

export function Help() {
  return <>
    <Hero><h1 className={s.title}>How it works</h1></Hero>
    <div className={styles.guide}>
      <h2>What Market is</h2>
      <p>Market is a marketplace on Ethereum for NFTs and Actions. An Action lets whoever holds it make one specific contract call, like minting a print, changing a setting or withdrawing fees. The creator decides the call when they make the Action, and it can’t be changed after. Each Action can be bought, sold, given away and used.</p>
      <h2>Buy an NFT</h2>
      <p>Choose <b>Buy NFT</b> to receive it in the same transaction. If delivery fails, the purchase also fails. You may still pay gas.</p>
      <h2>Buy an Action</h2>
      <p>An Action lets its holder make a specific call to a contract. Check what you can choose, who receives the result and what it costs to use. The creator writes the description, and resellers can’t change it.</p>
      <p>Choose <b>Buy and use</b> to do both together. If you buy and hold instead, you can use or resell later, subject to availability and expiry. If a later use fails, you keep it, but the purchase isn’t refunded.</p>
      <h2>Make an offer</h2>
      <p>Your ETH is held until the offer fills or you cancel it. If your offer for an NFT fills, collect it from <Link href="/account">your account</Link>. You can cancel an unfilled offer at any time. If the item expires, cancel your offer to get the ETH back. It goes to your Market balance.</p>
      <h2>Sell</h2>
      <p>Choose an NFT or Action you own, or <Link href="/sell?tab=new">define a new Action</Link>. The Action calls from its own address. If it needs permission or funding first, choose <b>Set up first</b>, then list it from <Link href="/sell">Sell</Link> when it’s ready.</p>
      <p>A listed NFT is held in Market until it sells. <b>Cancel listing</b> returns it to your wallet.</p>
      <h2>Get paid</h2>
      <p>ETH from sales and canceled offers goes to your Market balance. Withdraw it from <Link href="/account">your account</Link>.</p>
      <Link href="/docs">Developer documentation ↗</Link>
    </div>
  </>;
}
