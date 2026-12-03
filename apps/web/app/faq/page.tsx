import { Chrome } from "@/components/chrome";
import styles from "./FAQ.module.css";

// How things work. Product copy states facts and leaves the explanations here (design pass §3.6).
const QA: [string, string][] = [
  [
    "What is an order?",
    "A contract that holds what it trades. A listing holds one NFT, an offer holds ETH, a reserved action holds one change to an artwork.",
  ],
  [
    "What is an Actions token?",
    "Every order has one. Whoever owns it owns the order: they can cancel it, change its price and receive what it pays. It can be sent or sold like any NFT. Once an order is used, its Actions token stays with its owner as a record and controls nothing.",
  ],
  [
    "Buying the NFT or buying the Actions token?",
    "Buying the NFT moves it to your wallet and ends the listing. Buying the Actions token makes the listing yours with the NFT still inside it. Claim the NFT later, or list the Actions token again.",
  ],
  [
    "Why does it say I pay at most a price?",
    "A falling price can drop between sending and confirming. You send the price at the moment you send, and the difference is refunded.",
  ],
  [
    "What is the royalty limit?",
    "A listing records the highest royalty its seller accepts. If the collection raises its royalty above that, the sale stops instead of paying the seller less.",
  ],
  [
    "Why two wallet confirmations?",
    "The first allows Market to move the NFT; the second creates or accepts the order. A wallet that batches transactions does both at once. Approvals can be removed in Positions.",
  ],
  [
    "What does Claim do?",
    "It moves the NFT out of an order you own and into your wallet, and ends the order. An expired order is closed first, which can take a second confirmation.",
  ],
  [
    "What does Withdraw do?",
    "It sends you ETH that an ended offer still holds, or that a reserved action credited to you.",
  ],
  [
    "Why did accepting an offer stop?",
    "Accepting stops if you would receive less than shown, for example when the royalty changed before it confirmed.",
  ],
  [
    "What is a reserved action?",
    "An artwork can offer one paid change, such as a new palette. Its issuer sets the price, how much goes to the artwork, who can use it and when it expires. Each use credits the issuer the rest.",
  ],
];

export default function Page() {
  return (
    <Chrome mobileNav={{ title: "FAQ", backHref: "/" }}>
      <div className="page gutter">
        <h1 className={styles.title}>FAQ</h1>
        {QA.map(([q, a]) => (
          <details key={q} className={styles.item}>
            <summary className={styles.q}>{q}</summary>
            <p className={styles.a}>{a}</p>
          </details>
        ))}
      </div>
    </Chrome>
  );
}
