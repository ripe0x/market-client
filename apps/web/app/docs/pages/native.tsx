import { A, C, Note, Table, type Doc } from "../ui";
import { Diagram } from "./diagram";
import { guides } from "./native-guides";
import { references } from "./native-reference";
import sale from "../diagrams/seller-buyer.svg";
import custody from "../diagrams/custody.svg";
import lifecycle from "../diagrams/lifecycle.svg";
import contracts from "../diagrams/contracts.svg";

const overview: Doc = {
  slug: "", title: "Market V1", group: "Getting started",
  lead: "A seller lists Opepen #2 for 1 ETH. The buyer can take delivery immediately, hold the right to receive it or sell that right to someone else.",
  sections: [
    {
      id: "sale", title: "What changes hands?",
      body: <>
        <p>One contract, the <strong>Action</strong>, holds #2. It can call the collection to send that NFT to a chosen recipient. Market issues one ERC1155 <strong>unit</strong>. Whoever holds it controls delivery.</p>
        <Diagram src={sale} alt="The seller approves and lists #2. The buyer pays 1 ETH for the unit, then consumes it to receive #2. The seller earns 0.965 ETH at purchase." />
        <p>In this example the NFT application takes 1% and the collection quotes a 2.5% royalty. The seller can withdraw <strong>0.965 ETH</strong> as soon as the sale settles. Delivery and the optional receipt claim require no further seller approval.</p>
        <p>Follow the <A href="/docs/quickstart">seller and buyer walkthrough</A> or trace the <A href="/docs/economics">nine example outcomes</A>. All amounts are before gas. The Opepen scenario uses historical Ethereum state at block 26,623,455 and local Market contracts.</p>
      </>,
    },
    {
      id: "other-calls", title: "Beyond NFT delivery",
      body: <>
        <p>The same unit can control a different call. An artist can appoint an Action as the editor of a work. Selling the unit changes who can edit. Only exercising it changes the work.</p>
        <Table head={["Right", "Authority comes from", "Holder chooses"]} rows={[
          ["Deliver #2", "Collection records the Action as owner", "Recipient"],
          ["Edit a color once", "Artwork appoints the Action as editor", "24-bit color"],
          ["Mint an edition", "Collection authorizes the Action to mint", "Recipient and unit count"],
          ["Set a fee repeatedly", "Fee contract recognizes the Action", "Rate within bounds"],
        ]} />
        <p>Anyone can define an Action. Verify the target actually grants it permission. <A href="/docs/guides/actions">Create a one-use edit</A> or <A href="/docs/guides/composing">build a contract buyer</A>.</p>
      </>,
    },
    {
      id: "app", title: "Find your next step",
      body: <ul>
        <li>Browse <A href="/">listings</A>, <A href="/collections">collections</A> and <A href="/actions">Actions</A>. Open the Action for its terms, current orders and custody.</li>
        <li><A href="/sell">List an NFT</A> or <A href="/create">create an Action</A> for another target.</li>
        <li>Find <A href="/offers">offers</A>, check <A href="/activity">activity</A> and use <A href="/yours">Yours</A> for holdings, credits and claims.</li>
        <li><A href="/native-preview">Inspect and simulate</A> calls before using a wallet.</li>
      </ul>,
    },
  ],
};

const quickstart: Doc = {
  slug: "quickstart", title: "Sell and buy an NFT", group: "Getting started",
  lead: "Follow Opepen #2 from a seller’s wallet to a buyer’s wallet. The ERC721 and the unit that controls delivery have separate owners.",
  sections: [
    {
      id: "list", title: "List #2",
      body: <>
        <ol>
          <li>In <A href="/sell">Sell</A>, select the NFT or enter its contract address and token ID. Check the collection address even if the name and image look familiar.</li>
          <li>Enter 1 ETH and choose <strong>Review listing</strong>. Check the application fee, current royalty and minimum proceeds for each NFT. In this example the minimum defaults to 0.965 ETH.</li>
          <li>Choose <strong>List NFT</strong>. Approve the configured <C>NFTListings</C> contract for #2. Approval alone leaves the NFT with you.</li>
          <li>The helper calls <C>createAndAsk</C> as issuer. The deposit, issuance to your wallet and listing succeed together. Check custody and your unit in <A href="/yours">Yours</A>.</li>
        </ol>
        <Note>Each NFT gets its own Action. A compatible wallet may group the calls atomically. With separate transactions an earlier approval or listing can remain after a later failure. Check completed steps before retrying.</Note>
        <p>A royalty can change before a fill. A 100% request leaves the seller zero after the fee and capped royalty. The 0.965 ETH minimum blocks that sale. Confirm a zero minimum only if you accept receiving nothing.</p>
      </>,
    },
    {
      id: "cancel", title: "Change the price or retrieve #2",
      body: <>
        <p>Open your Action. <strong>Edit listing</strong> replaces your ask. <strong>Cancel listing</strong> removes the ask and leaves the NFT in custody. You still hold one unit and earn zero sale proceeds.</p>
        <p>To get #2 back, choose <strong>Take delivery</strong> with your own wallet as beneficiary. Review and confirm. The Action calls the collection, your unit burns and the collection should report your address as owner. After a sale the buyer controls delivery.</p>
        <Diagram src={custody} alt="The Action owns #2 through two unit sales. On execution the NFT goes to the beneficiary and the last exercising holder gets the claim." />
      </>,
    },
    {
      id: "buy", title: "Choose delivery or resale",
      body: <>
        <p>Open the listing and check the collection, token ID, Action address, custody, seller and price. The seller holds the ERC1155 unit. The collection reports the Action as owner of #2.</p>
        <Table head={["Choice", "Market call", "After confirmation"]} rows={[
          ["Buy NFT", "buyAndExecute", "The recipient gets #2. The buyer has no delivery unit left."],
          ["Buy and hold", "buy", "You own one unit. The Action still holds #2."],
          ["List for sale", "ask", "You offer your unit to another buyer. Custody stays put."],
          ["Take delivery", "execute", "Your unit is consumed. The chosen recipient gets #2."],
        ]} />
        <Note kind="warn">A paused collection can still report custody. A failed combined delivery reverses the purchase. A standalone purchase can settle despite a pause. Later delivery failure gives no refund.</Note>
        <p>After delivery check <C>ownerOf(2)</C>. The exercising holder can claim a separate collectible in <A href="/yours">Yours</A>. Receiving the NFT alone gives no claim.</p>
      </>,
    },
    {
      id: "offer", title: "Make or accept an offer",
      body: <>
        <p>Choose <strong>Make offer</strong> on an existing Action. Market holds the full ETH amount. An accepted offer delivers units to the bidder. Use the unit separately for NFT delivery.</p>
        <p><strong>Edit offer</strong> sets a new remaining quantity and price. Review the additional ETH or released credit. <strong>Cancel offer</strong> releases unspent escrow as credit. Withdraw that credit from Yours.</p>
        <p>As holder, choose <strong>Accept offer</strong> to sell to a specific bidder. Review the total minimum proceeds. Acceptance removes your ask, including after a partial sale. <A href="/docs/reference/order">Read the order rules</A>.</p>
      </>,
    },
  ],
};

const concepts: Doc = {
  slug: "concepts", title: "How the contracts fit", group: "Getting started",
  lead: "Market checks who holds a unit. The Action defines the call. The target decides what that call can do.",
  sections: [
    {
      id: "authority", title: "One address per issuance",
      body: <>
        <Diagram src={contracts} alt="A holder calls Market, Market calls the Action, and the target sees the Action address. The Action checks the optional policy. Payments holds credits." />
        <p>The Action address, read as an unsigned integer, is also its ERC1155 ID on this Market. A transfer changes balances while the target sees the same caller. A matching function name or identical terms on another Action establish no authority.</p>
        <Table head={["Question", "Read"]} rows={[
          ["What can the holder call?", "Action.spec(), preview(context) and executionValue(units)"],
          ["Who controls it?", "Market.balanceOf(holder, id) and the target’s grant or custody"],
          ["Can it trade?", "Market.live(id), the named quote and receiver acceptance"],
          ["Who can withdraw?", "Payments.creditOf(account)"],
        ]} />
      </>,
    },
    {
      id: "lifetime", title: "Separate units and receipts",
      body: <>
        <Diagram src={lifecycle} alt="Consumption decreases supply. Expiry leaves units transferable. The exercising holder can claim an existing receipt even after expiry or exhaustion." />
        <p>One invocation can consume many units but creates one receipt record. Reusable calls preserve the units and create no record. An operator approved for transfers cannot use a holder’s units on their behalf.</p>
        <p>A finite Action deadline stops trading and use at that timestamp. Remaining units can transfer, outstanding offers need cancellation, and no refund arises. An order itself has no independent expiry. A fill can specify its own last valid second.</p>
      </>,
    },
    {
      id: "custody", title: "What can be recovered?",
      body: <>
        <p>The standard NFT policy requires a perpetual delivery right. Any unrelated assets sent to the Action may be unreachable. A generic Action that expires while holding an NFT can strand it permanently.</p>
        <Note kind="warn">Use expiring custody only with a demonstrated independent recovery path or deliberate permanent commitment. Market has no administrator to retrieve deposits. Sweeping sends only idle ETH to the fixed surplus recipient.</Note>
      </>,
    },
  ],
};

const economics: Doc = {
  slug: "economics", title: "Nine economic outcomes", group: "Getting started",
  lead: "Worked V1 scenarios in ETH before gas. The Opepen cases use local contracts against historical Ethereum block 26,623,455. Other cases use local examples.",
  sections: [
    {
      id: "delivery", title: "NFT settlement",
      body: <Table head={["Case", "Outcome"]} rows={[
        ["1 · Two sales", "#2 sells for 1, then 2. The original seller withdraws 0.965. The reseller withdraws 1.93, a net 0.93. The artist gets 0.075 and Income gets 0.03. The recipient receives #2 and the payer claims one collectible through the buyer helper. Escrow and remaining credits are zero."],
        ["2 · No sale or failed delivery", "Canceling leaves #2 in custody until retrieval and earns zero. In a separate paused collection, a combined 1 ETH attempt settles zero. After unpausing, retry delivers one NFT and credits the seller 0.99."],
        ["3 · Maximum royalty", "At 1 gross, a 1% fee and a 100% royalty request, a zero minimum permits 0.99 to the royalty recipient, 0.01 to Income and zero to the seller. A positive minimum blocks that fill."],
      ]} />,
    },
    {
      id: "orders", title: "Offers, expiry and recurring rights",
      body: <Table head={["Case", "Outcome"]} rows={[
        ["4 · Partial bid", "Fund 10. Buying three units at 1 leaves 7. Add 2, reduce 9 to 4, then cancel. The bidder withdraws 5 + 4 and keeps three units. The seller withdraws 3. No escrow or credits remain. A fill before an edit invalidates the saved edit."],
        ["5 · Expiry", "A year later the buyer holds one unusable unit with zero refund. The seller withdraws 0.9. A different bidder cancels and withdraws 0.95. The application separately frees the reservation."],
        ["6 · Reusable Income", "The seller withdraws 0.3 of 0.4 while listed for 1. A purchase requiring a 0.4 withdrawal reverts. Requiring 0.1 succeeds. The buyer spends 0.9 net and keeps the unit. The seller has 1 in sale credit."],
      ]} />,
    },
    {
      id: "execution", title: "Execution and application behavior",
      body: <Table head={["Case", "Outcome"]} rows={[
        ["7 · Reserved capacity", "Of 16 reserved units, one use pays 0.2 at both 10 and 200 gwei base fee with a 2 gwei tip. Full use pays 3.2. No demand or a missing grant pays zero. A high-price use pays 20. Application reconciliation frees unused capacity after expiry. Unused units remain."],
        ["8 · Delivery rebate", "The Collect example rejects a new 0.1 credit to itself, reversing the 1 ETH purchase. A direct buyer can withdraw 0.1. An unsolicited 0.1 credited to Collect earlier stays there without a withdrawal path."],
        ["9 · Two ways to use", "Two reusable calls at 0.1 pay the target 0.2 and leave one transferable unit. In a separate edition, two calls consume five units and leave 95."],
      ]} />,
    },
  ],
};

export const nativeDocs: Doc[] = [overview, quickstart, concepts, economics, ...guides, ...references];
