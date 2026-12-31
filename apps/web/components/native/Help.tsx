import Link from "./MarketLink";
import { Hero } from "@/components/ui";
import s from "./Market.module.css";
import styles from "./Discovery.module.css";

export function Help() {
  return <>
    <Hero><h1 className={s.title}>About Market</h1></Hero>
    <div className={styles.guide}>
      <h2>Why Market is</h2>
      <p>On Ethereum, being allowed to do something usually comes with owning something else. Market separates the two. An Action is permission to make one specific contract call, and it can change hands any number of times before anyone uses it.</p>
      <p>Say an artist lets one Action change an artwork’s background color once. You could buy that edit today, hold it for ten years, then sell it. The artwork looks exactly the same until someone uses it.</p>
      <p>Each Action has its own address. The contract it calls decides what that address may do, and only the holder can use the Action. An Action can be used once or many times, have one unit or many, and expire or last indefinitely.</p>
      <p>Contracts can use Market too. Other contracts can already see whether a CryptoPunk is for sale, read its price and buy it. Market works the same way for NFTs and Actions: a contract can read the terms, check what’s listed, and buy and use an Action in one transaction.</p>
      <p>Market’s core contract can’t be changed and has no administrator. Anyone can create a new kind of Action without approval, and the contract it calls still decides what it allows.</p>
      <h2>What Market is</h2>
      <p>Market is a marketplace on Ethereum for NFTs and Actions. An Action might mint a print, change a setting or withdraw fees. The creator decides the call when they make the Action, and it can’t be changed after. Each Action can be bought, sold, given away and used.</p>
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
