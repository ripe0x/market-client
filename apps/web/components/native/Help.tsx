import Link, { useDeployment } from "./MarketLink";
import { isRelease } from "@/lib/marketRelease";
import { Hero } from "@/components/ui";
import s from "./Market.module.css";
import styles from "./Discovery.module.css";

export function Help() {
  const deployment = useDeployment();
  return <>
    <Hero><h1 className={s.title}>About Market</h1></Hero>
    <div className={styles.guide}>
      <h2>Why Market is</h2>
      <p>Market makes permission tradable. An Action is permission to make one contract call, and it can change hands any number of times before anyone uses it.</p>
      <p>For example, an artist could sell one change to an artwork’s background color. The buyer can make the change, keep it for later or sell it. The artwork stays the same until someone uses it.</p>
      <p>The contract being called decides what an Action may do. Only the holder can use it.</p>
      <p>Other contracts can read listings, then buy and use an Action in one transaction, the way they can buy from the CryptoPunks market.</p>
      <p>The core can’t be changed and has no administrator. Anyone can create a new kind of Action.</p>
      <h2>What Market is</h2>
      <p>Market is a marketplace on Ethereum for NFTs and Actions. An Action might mint a print, change a setting or withdraw fees. The creator decides the call when they make the Action, and it can’t be changed after. Each Action can be bought, sold, given away and used.</p>
      <h2>Buy an NFT</h2>
      <p>Choose <b>Buy NFT</b> to receive it in the same transaction. If delivery fails, the purchase also fails. You may still pay gas.</p>
      <h2>Buy an Action</h2>
      <p>An Action lets its holder make a specific call to a contract. Check what you can choose, who receives the result and what it costs to use. The creator writes the description, and resellers can’t change it.</p>
      <p>Choose <b>Buy and use</b> to do both together. If you buy and hold instead, you can use or resell later, subject to availability and expiry. If a later use fails, you keep it, but the purchase isn’t refunded.</p>
      <h2>Make an offer</h2>
      <p>Your ETH is held until the offer fills or you cancel it. If your offer for an NFT fills, collect it from <Link href="/account">your account</Link>. You can cancel an unfilled offer at any time. If the item expires, cancel your offer to release the ETH.</p>
      <h2>Sell</h2>
      <p>Choose an NFT or Action you own, or <Link href="/sell?tab=new">define a new Action</Link>. The Action calls from its own address. If it needs permission or funding first, choose <b>Set up first</b>, then list it from <Link href="/sell">Sell</Link> when it’s ready.</p>
      <p>A listed NFT is held in Market until it sells. <b>Cancel listing</b> returns it to your wallet.</p>
      <h2>Get paid</h2>
      {deployment?.sellerPayout ? <>
        <p>When someone buys your listing here, Market tries to send your full balance to your wallet, including ETH from earlier sales and canceled offers. The buyer pays the gas.</p>
        <p>If the transfer fails, the sale still goes through. The ETH stays in your Market balance. Accepting an offer or canceling one also adds ETH to your balance.</p>
      </> : <p>ETH from sales and canceled offers goes to your Market balance.</p>}
      <p>You can <Link href="/account">withdraw your balance</Link> to your wallet or another address.{deployment && !deployment.sellerPayout && isRelease(deployment) && " Anyone can pay the gas to send your full balance to your wallet. Only you can send it elsewhere."}</p>
      <Link href="/docs">Developer documentation ↗</Link>
    </div>
  </>;
}
