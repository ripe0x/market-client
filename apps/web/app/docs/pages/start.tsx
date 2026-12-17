import { A, C, Code, Note, Table, type Doc } from "../ui";
import { Diagram } from "./diagram";
import { guides } from "./guides";
import { references } from "./reference";
import sale from "../diagrams/seller-buyer.svg";
import custody from "../diagrams/custody.svg";
import lifecycle from "../diagrams/lifecycle.svg";
import contracts from "../diagrams/contracts.svg";

const overview: Doc = {
  slug: "", title: "Market V1", group: "Getting started",
  lead: "Market lets contracts create, trade and exercise rights to call other contracts on Ethereum. Each right has an address, an immutable call definition and a supply of ERC1155 units.",
  sections: [
    {
      id: "sale", title: "What changes hands?",
      body: <>
        <p>Suppose a seller lists Opepen #2 for 1 ETH. A contract called an <strong>Action</strong> holds #2. It can call the collection to send that NFT to a chosen recipient. Market issues one ERC1155 <strong>unit</strong>. Whoever holds it controls delivery.</p>
        <Diagram src={sale} alt="The seller approves and lists #2. The buyer pays 1 ETH for the unit, then consumes it to receive #2. The seller earns 0.965 ETH at purchase." />
        <p>In this example the NFT application takes 1% and the collection quotes a 2.5% royalty. The seller can withdraw <strong>0.965 ETH</strong> as soon as the sale settles. Delivery and the optional receipt claim require no further seller approval.</p>
        <p>Follow the <A href="/docs/quickstart">seller and buyer walkthrough</A> or trace the <A href="/docs/economics">nine example outcomes</A>. Prices, royalties and fees here are examples before gas.</p>
      </>,
    },
    {
      id: "other-calls", title: "Beyond NFT delivery",
      body: <>
        <p>A creator can define an Action for another call. An artist can appoint an Action as the editor of a work. Selling the unit changes who can edit. Only exercising it changes the work.</p>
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
      id: "build", title: "Build with Market",
      body: <ul>
        <li><A href="/docs/concepts">Trace the contracts</A> from issuance through execution and a receipt claim.</li>
        <li><A href="/docs/reference/order">Find a price and settle a trade</A> using a maker, order ID and quantity.</li>
        <li><A href="/docs/guides/clients">Integrate a signing client</A> or <A href="/docs/guides/indexing">reconstruct the order book</A> from events.</li>
        <li><A href="/docs/deployments">Verify contract identities</A> before granting approvals or sending funds.</li>
      </ul>,
    },
  ],
};

const quickstart: Doc = {
  slug: "quickstart", title: "Sell and buy an NFT", group: "Getting started",
  lead: "Follow Opepen #2 from the seller to the buyer. The collection tracks the NFT. Market tracks the unit that controls its delivery.",
  sections: [
    {
      id: "list", title: "Seller · list #2 for 1 ETH",
      body: <>
        <p>The seller wants at least 0.965 ETH after a 1% application fee and an estimated 2.5% royalty. The calls below run from the seller’s wallet. Here <C>collection</C> is the ERC721 contract, <C>listings</C> is NFTListings and <C>market</C> is the Market that it uses. <A href="/docs/deployments">Check those addresses first.</A></p>
        <Code>{`
collection.approve(address(listings), 2);
uint256 id = listings.list(collection, 2, 100, 1 ether, 0.965 ether);
        `}</Code>
        <ol>
          <li>Approval lets NFTListings move #2. The seller still owns it. If a separate listing transaction fails, that approval can remain.</li>
          <li><C>list</C> checks ownership and the expected fee of 100 basis points. It predicts a delivery Action’s address and transfers #2 there.</li>
          <li>NFTListings calls <C>market.createAndAsk</C>. Market deploys the Action, issues one unit to the seller and posts the ask. The helper checks custody. All steps inside <C>list</C> succeed or revert together.</li>
        </ol>
        <p>From a contract wallet, use the return value. From a transaction receipt, read the Action ID in Market’s <C>Created</C> event. A wallet contract receiving units must accept ERC1155 transfers.</p>
        <Table head={["Read after listing", "Expected"]} rows={[
          ["collection.ownerOf(2)", "Address of market.actionOf(id)"],
          ["market.balanceOf(seller, id)", "1 unit"],
          ["market.askOf(id, seller)", "1 unit at 1 ETH, minimum 0.965 ETH"],
          ["market.payments().creditOf(seller)", "No sale proceeds yet"],
        ]} />
        <Note kind="warn">The royalty can change before settlement. If the collection asks for 100%, a zero minimum allows the seller to receive nothing. This minimum blocks that fill.</Note>
      </>,
    },
    {
      id: "buy", title: "Buyer · pay and take delivery",
      body: <>
        <p>Read <C>policy.actionForToken(address(collection), 2)</C> from the trusted NFTPolicy. Check the nonzero Action ID, confirm custody and inspect the seller’s ask. Save its ID as <C>reviewedOrderId</C> and choose a <C>uint64 validUntil</C> in Unix seconds.</p>
        <Code>{`
(uint256 gross,, uint256 orderId) =
    market.quoteBuy(id, seller, address(this), 1);
require(orderId == reviewedOrderId && gross == 1 ether);

uint256 receiptId = market.buyAndExecute{value: gross}(
    id, seller, 1, orderId, validUntil, 1, recipient, 0
);
require(collection.ownerOf(2) == recipient);
        `}</Code>
        <p>This excerpt runs in the buyer’s contract wallet. Market transfers one unit to the wallet, consumes it and calls the Action. The Action calls <C>collection.transferFrom(address(action), recipient, 2)</C>. The policy checks the owner again. Delivery costs zero additional ETH for this Action.</p>
        <p>Choose a recipient that can control the NFT. The transfer does not call an ERC721 receiver hook. The exercising wallet can later call <C>market.claimReceipt(receiptId, recipient)</C> to mint a separate ERC1155 collectible.</p>
        <Note>See <A href="/docs/guides/composing">Build a contract buyer</A> for a helper that spends on someone else’s behalf. The helper must account for receipt claims and returned ETH.</Note>
      </>,
    },
    {
      id: "settle", title: "Seller · withdraw proceeds",
      body: <>
        <p>At settlement, Payments credits 0.965 ETH to the seller, 0.025 ETH to the royalty recipient and 0.01 ETH to the Income Action. The seller calls Payments from the credited wallet and chooses an address that accepts ETH.</p>
        <Code>{`
require(market.payments().creditOf(address(this)) >= 0.965 ether);
market.payments().withdraw(destination, 0.965 ether);
        `}</Code>
        <p>These proceeds settle on sale even if the buyer chooses to wait for delivery. The seller has no further role in execution.</p>
      </>,
    },
    {
      id: "hold", title: "Buyer · hold or resell instead",
      body: <>
        <p>To buy only the unit, use <C>market.buy</C> in place of <C>buyAndExecute</C>. The NFT stays in the Action. At a 2 ETH resale with the same deductions, the second seller receives 1.93 ETH.</p>
        <Diagram src={custody} alt="The Action owns #2 through two unit sales. On execution the NFT goes to the beneficiary and the last exercising holder gets the claim." />
        <Note kind="warn">A paused collection can still report custody. Failed delivery reverses a combined purchase. A standalone purchase can settle during a pause. Later delivery failure gives no refund.</Note>
      </>,
    },
    {
      id: "cancel", title: "Holder · edit, cancel or retrieve",
      body: <>
        <p>While you hold the unit, <C>market.ask(id, 1, 2 ether, 1.93 ether)</C> posts or replaces your ask. To cancel the ask and retrieve #2 yourself, make these calls as the holder.</p>
        <Code>{`
market.cancelAsk(id);
market.execute(id, 1, address(this), 0);
        `}</Code>
        <p>The first call removes the ask and earns zero. The second consumes the unit and delivers #2 to your wallet. You can also execute directly, since burning a unit clears your ask.</p>
      </>,
    },
    {
      id: "offer", title: "Bidder · make an offer",
      body: <p>A bidder can fund a <C>bid</C> on an existing Action even without an ask. The holder can accept with <C>sell</C>, specifying minimum total proceeds. The bidder receives the unit and controls delivery. See <A href="/docs/reference/order">orders and fills</A> for escrow, edits and cancellation.</p>,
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
  lead: "Amounts are in ETH before gas. These examples separate the price of a unit, the cost of exercising it and the credit each account can withdraw.",
  sections: [
    {
      id: "delivery", title: "NFT settlement",
      body: <Table head={["Case", "Outcome"]} rows={[
        ["1 · Two sales", "#2 sells for 1, then 2. The original seller withdraws 0.965. The reseller withdraws 1.93, a net 0.93. The artist gets 0.075 and the Income holder withdraws 0.03. The recipient receives #2 and the payer claims one collectible through the buyer helper. Escrow and remaining credits are zero."],
        ["2 · No sale or failed delivery", "Canceling leaves #2 in custody until retrieval and earns zero. In a separate paused collection, a combined 1 ETH attempt settles zero. After unpausing, retry delivers one NFT and credits the seller 0.99."],
        ["3 · Maximum royalty", "At 1 gross, a 1% fee and a 100% royalty request, a zero minimum permits 0.99 to the royalty recipient, 0.01 to Income and zero to the seller. A positive minimum blocks that fill."],
      ]} />,
    },
    {
      id: "orders", title: "Offers, expiry and recurring rights",
      body: <Table head={["Case", "Outcome"]} rows={[
        ["4 · Partial bid", "Fund 10. Buying three units at 1 leaves 7. Add 2, reduce 9 to 4, then cancel. The bidder withdraws 5 + 4 and keeps three units. The seller withdraws 3. No escrow or credits remain. A fill before an edit invalidates the saved edit."],
        ["5 · Expiry", "A buyer pays 0.9 for a reservation. One year after expiry the buyer holds one unusable unit with zero refund. The seller withdraws 0.9. A different bidder cancels and withdraws 0.95. The application separately frees the reservation."],
        ["6 · Reusable Income", "The seller withdraws 0.3 of 0.4 while listed for 1. A purchase requiring a 0.4 withdrawal reverts. Requiring 0.1 succeeds. The buyer spends 0.9 net and keeps the unit. The seller has 1 in sale credit."],
      ]} />,
    },
    {
      id: "execution", title: "Execution and application behavior",
      body: <Table head={["Case", "Outcome"]} rows={[
        ["7 · Reserved capacity", "Of 16 reserved units, one use pays 0.2 at both 10 and 200 gwei base fee with a 2 gwei tip. Full use pays 3.2. No demand or a missing grant pays zero. A high-price use pays 20. Application reconciliation frees unused capacity after expiry. Unused units remain."],
        ["8 · Delivery rebate", "Collect, an example contract buyer, rejects a new 0.1 credit to itself, reversing the 1 ETH purchase. A direct buyer can withdraw 0.1. An unsolicited 0.1 credited to Collect earlier stays there without a withdrawal path."],
        ["9 · Two ways to use", "Two reusable calls at 0.1 pay the target 0.2 and leave one transferable unit. In a separate edition, two calls consume five units and leave 95."],
      ]} />,
    },
  ],
};

export const docs: Doc[] = [overview, quickstart, concepts, economics, ...guides, ...references];
