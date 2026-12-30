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
  lead: "Market lets wallets and contracts create, trade, and exercise rights to call contracts on Ethereum. Each Action has an address, an immutable call definition, and a supply of ERC1155 units.",
  sections: [
    {
      id: "sale", title: "What changes hands?",
      body: <>
        <p>Start with the <A href="/docs/deployments">contract addresses and ABIs</A> or follow a <A href="/docs/quickstart#sepolia">sale on Sepolia</A>.</p>
        <p>Suppose a seller lists Opepen #2 for 1 ETH. A contract called an <strong>Action</strong> holds #2. It can call the collection to send that NFT to a chosen recipient. Market issues one ERC1155 <strong>unit</strong>. Whoever holds it controls delivery.</p>
        {process.env.NEXT_PUBLIC_MARKET_V1 === "1" && process.env.NEXT_PUBLIC_DOCS_ONLY !== "1" && (
          <p><A href="/native-preview">Transaction inspector</A> · Read contract state and simulate calls without signing.</p>
        )}
        <Diagram src={sale} alt="The seller approves and lists #2. The buyer pays 1 ETH for the unit, then consumes it to receive #2. The seller earns 0.965 ETH at purchase." />
        <p>In this example the NFT application takes 1% and the collection quotes a 2.5% royalty. The seller can withdraw <strong>0.965 ETH</strong> as soon as the sale settles. Delivery and the optional receipt claim require no further seller approval.</p>
        <p>Follow the <A href="/docs/quickstart">seller and buyer walkthrough</A> or trace the <A href="/docs/economics">example outcomes</A>. Prices, royalties and fees here are examples before gas.</p>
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
        <li><A href="/docs/deployments">Check the network and contract addresses</A> before granting approvals or sending funds.</li>
      </ul>,
    },
  ],
};

const quickstart: Doc = {
  slug: "quickstart", title: "Sell and buy an NFT", group: "Getting started",
  lead: "Imagine listing Opepen #2 for 1 ETH. The collection tracks the NFT. Market tracks the unit that controls its delivery.",
  sections: [
    {
      id: "list", title: "Seller · list #2 for 1 ETH",
      body: <>
        <p>The seller wants at least 0.965 ETH after a 1% application fee and an estimated 2.5% royalty. The Solidity excerpts use contract wallets. To try the flow on Sepolia, substitute an ERC721 you own on that network, its token ID, and your own price and minimum. Here <C>collection</C> is the ERC721 contract, <C>listings</C> is NFTListings and <C>market</C> is the Market that it uses. <a href="/docs/sepolia-1.1.0.json">Check the Sepolia contracts.</a> Read <C>feePolicy.currentFee()</C> and confirm the rate matches the <C>100</C> basis points used here.</p>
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
        <p>The buyer knows the collection, token ID, and seller. Read the seller’s ask and save its order ID as <C>reviewedOrderId</C> before signing. Set <C>validUntil</C> to a Unix timestamp in seconds. Inside the buyer’s wallet, resolve the delivery right again through NFTPolicy.</p>
        <Code>{`
uint256 id = policy.actionForToken(address(collection), 2);
require(id != 0 && collection.ownerOf(2) == address(market.actionOf(id)));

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
        <p>While you hold the unit, <C>market.ask(id, 1, 2 ether, 1.93 ether)</C> posts or replaces your ask. If you still hold the delivery unit, you can cancel your ask and retrieve #2.</p>
        <Code>{`
market.cancelAsk(id);
market.execute(id, 1, address(this), 0);
        `}</Code>
        <p>The first call removes the ask and earns zero. The second consumes the unit and delivers #2 to your wallet. You can also execute directly, since burning a unit clears your ask.</p>
      </>,
    },
    {
      id: "sepolia", title: "Trace a sale on Sepolia",
      body: <>
        <p>These transactions use a test print, CanaryPrint #2. The seller and wallet B share a controller. Each sale pays a 1% application fee and a 5% royalty. Follow the transaction links to compare the ERC1155 transfers with the ERC721 transfers.</p>
        <Table head={["Transaction", "What changed", "Owner of #2"]} rows={[
          [<A key="15" href="https://evm.now/tx/0x81d0aa0bab5d5493e3b0cf6650bf18c8eac9eb8fe53f9287ff420c763475c360?chainId=11155111">List</A>, "The seller deposits #2 and receives one delivery unit.", "Action"],
          [<A key="16" href="https://evm.now/tx/0x069db2f3b690731f61573b19059fb766264df78ff4473c39d0f09e060b925435?chainId=11155111">Buy</A>, "Wallet B pays 0.008 ETH for the unit. The seller earns 0.00752 ETH.", "Action"],
          [<A key="17" href="https://evm.now/tx/0x134085cf68a1e558d5661dc5fd658342c4fa4509d79559dbc43d0303e3d1683b?chainId=11155111">Relist</A>, "Wallet B asks 0.002 ETH for the same unit.", "Action"],
          [<A key="18" href="https://evm.now/tx/0x427207b552bd7ec52e73ef9ea08e7fa2cda36e399ee5a4fc895197202facba00?chainId=11155111">Buy and execute</A>, "The original seller buys the unit and exercises it. Wallet B earns 0.00188 ETH.", "Original seller"],
        ]} />
        <p>The NFT moves only on deposit and delivery. Both trades settle independently. The final purchase burns the unit and creates one receipt record.</p>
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
  slug: "economics", title: "Economics", group: "Getting started",
  lead: "Amounts are in ETH before gas. These examples separate the price of a unit, the cost of exercising it and the credit each account can withdraw.",
  sections: [
    {
      id: "delivery", title: "NFT settlement",
      body: <Table head={["Case", "Outcome"]} rows={[
        ["Two sales", "#2 sells for 1, then 2. The original seller withdraws 0.965. The reseller withdraws 1.93, a net 0.93. The artist gets 0.075 and the Income holder withdraws 0.03. The recipient receives #2 and the payer claims one collectible through the buyer helper. Escrow and remaining credits are zero."],
        ["No sale or failed delivery", "Canceling leaves #2 in custody until retrieval and earns zero. In a separate paused collection, a combined 1 ETH attempt settles zero. After unpausing, retry delivers one NFT and credits the seller 0.99."],
        ["Maximum royalty", "At 1 gross, a 1% fee and a 100% royalty request, a zero minimum permits 0.99 to the royalty recipient, 0.01 to Income and zero to the seller. A positive minimum blocks that fill."],
      ]} />,
    },
    {
      id: "orders", title: "Offers, expiry and recurring rights",
      body: <Table head={["Case", "Outcome"]} rows={[
        ["Partial bid", "Bid 1 per unit for 10 units. A fill of three leaves 7 in escrow. Add 2 to bid for nine, reduce the bid to four, then cancel. The bidder withdraws 5 + 4 and keeps three units. The seller withdraws 3. No escrow or credits remain. A fill before an edit invalidates the saved edit."],
        ["Expiry", "A buyer pays 0.9 for a reservation. One year after expiry the buyer holds one unusable unit with zero refund. The seller withdraws 0.9. A different bidder cancels and withdraws 0.95. The application separately frees the reservation."],
        ["Reusable Income", "The holder lists the Income unit for 1, then withdraws 0.3 of its 0.4 credit. A purchase requiring a 0.4 withdrawal reverts. Buying and withdrawing the remaining 0.1 in one transaction succeeds. The buyer spends 0.9 net and keeps the unit. The seller has 1 in sale credit."],
      ]} />,
    },
    {
      id: "execution", title: "Execution and application behavior",
      body: <Table head={["Case", "Outcome"]} rows={[
        ["Reserved capacity", "An app reserves 16 uses at 0.2 per unit. Exercising one costs 0.2 plus gas. Exercising all 16 costs 3.2 plus gas. The app can release unused capacity after expiry. Unused units remain."],
        ["Delivery rebate", "Collect, an example contract buyer, rejects a new 0.1 credit to itself, reversing the 1 ETH purchase. A direct buyer can withdraw 0.1. An unsolicited 0.1 credited to Collect earlier stays there without a withdrawal path."],
        ["Two ways to use", "Two reusable calls at 0.1 pay the target 0.2 and leave one transferable unit. In a separate edition, two calls consume five units and leave 95."],
      ]} />,
    },
  ],
};

export const docs: Doc[] = [overview, quickstart, concepts, economics, ...guides, ...references];
