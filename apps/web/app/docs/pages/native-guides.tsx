import { A, C, Code, Note, Table, type Doc } from "../ui";
import { Diagram } from "./diagram";
import execution from "../diagrams/execution.svg";

const actions: Doc = {
  slug: "guides/actions", group: "Guides", title: "Create an Action",
  lead: "Sell one edit to an artwork. The artist appoints a permanent editor contract. Buyers can trade control of that editor until one holder chooses the color.",
  sections: [
    {
      id: "define", title: "Define the choice",
      body: <>
        <p>Suppose an artwork contract exposes <C>paint(uint24 color)</C> and allows only its appointed editor to call it. The 24 bits encode red, green and blue. The holder can choose any integer from black (0) to white (16,777,215).</p>
        <ol>
          <li>In <A href="/create">Create</A> enter the artwork contract as target and <C>function paint(uint24 color)</C> as the declaration. Choose <strong>Number</strong> with minimum 0 and maximum 16777215.</li>
          <li>Choose one consumable unit, maximum one per call, zero use cost and no expiry. Set the initial holder and the fixed surplus recipient deliberately.</li>
          <li>Choose <strong>Build terms</strong>. Review the target, argument sources, code hash and terms before confirming. For a custom policy, supply the complete JSON specification instead.</li>
        </ol>
        <p>Issuance gives the holder a unit. The artwork must separately recognize the Action address. Verify the terms before making any permanent grant.</p>
      </>,
    },
    {
      id: "solidity", title: "Create, grant and list in Solidity",
      body: <>
        <p>Here the issuer is the caller, <C>art</C> is the artwork contract and <C>market</C> is the selected V1 Market. The selector identifies the function. The Number word reserves its only argument for the exercising holder.</p>
        <Code>{`
Spec memory s;
s.target = address(art);
s.targetHash = s.target.codehash;
s.selector = art.paint.selector;
s.words = new Word[](1);
s.words[0] = Word(Source.Number, 0);
s.maxNumber = type(uint24).max;
s.supply = 1;
s.maxUnits = 1;
s.consumable = true;
s.surplusTo = issuer;

uint256 id = market.create(s, issuer);
Action action = market.actionOf(id);
require(keccak256(abi.encode(action.spec())) == keccak256(abi.encode(s)));
art.assign(address(action));
require(art.editor() == address(action));
market.ask(id, 1, 1 ether, 1 ether);
        `}</Code>
        <p>The artwork supplies <C>assign</C> and <C>editor</C>. The market does not grant access to an arbitrary target. A contract issuer receiving units must accept ERC1155 and be able to withdraw its own proceeds.</p>
      </>,
    },
    {
      id: "use", title: "Exercise once",
      body: <>
        <p>The holder can resell the unused unit at any price. To change the artwork, select <strong>Use Action</strong> and enter a color as an unsigned integer. For example, 1193046 is hexadecimal <C>0x123456</C>.</p>
        <Code>{`
uint256 receiptId = market.execute(id, 1, msg.sender, 0x123456);
require(art.color() == 0x123456);
        `}</Code>
        <p>In this contract example the caller of Market holds the unit and gets the receipt claim. The artwork ignores the beneficiary because its only argument is the color. Anyone relying on the effect should check the target in the same transaction.</p>
      </>,
    },
  ],
};

const composing: Doc = {
  slug: "guides/composing", group: "Guides", title: "Build a contract buyer",
  lead: "Start with the resource you trust. For Opepen #2, ask the collection who owns the NFT, then discover the unit that controls that owner.",
  sections: [
    {
      id: "discover", title: "Resolve custody and quote",
      body: <>
        <p>Assume a configured Market, its trusted NFT policy and the intended collection. The buyer contract accepts ERC1155, has a budget in wei and has chosen a recipient. Any trait selection or eligibility check belongs in the buyer.</p>
        <Code>{`
uint256 id = policy.actionForToken(address(collection), 2);
require(id != 0);
Action action = market.actionOf(id);
require(collection.ownerOf(2) == address(action));

(address seller, Order memory ask) = market.bestAsk(id);
require(seller != address(0) && ask.quantity == 1);
(uint256 gross,, uint256 orderId) =
    market.quoteBuy(id, seller, address(this), 1);
require(orderId == ask.orderId && gross <= budget);
        `}</Code>
        <p>Token ID 2 identifies the NFT. The Action ID identifies its delivery right. The order ID identifies the seller’s specific ask. A price change replaces the order while custody stays at the same address.</p>
      </>,
    },
    {
      id: "deliver", title: "Require delivery in the same transaction",
      body: <>
        <Code>{`
Context memory c = Context(address(this), recipient, 1, 0);
bytes memory expected = abi.encodeCall(
    IERC721.transferFrom, (address(action), recipient, 2)
);
require(keccak256(action.preview(c)) == keccak256(expected));
require(action.executionValue(1) == 0);

uint256 receiptId = market.buyAndExecute{value: gross}(
    id, seller, 1, orderId, validUntil, 1, recipient, 0
);
require(collection.ownerOf(2) == recipient);
        `}</Code>
        <p>The buyer supplies <C>uint64 validUntil</C>. Keep all checks inside the same outer transaction. A failed requirement rolls back settlement. To wait instead, call <C>buy</C> and keep the unit. Verify all possible argument sources before buying a right for later use.</p>
        <Diagram src={execution} alt="Market locks the ID, settles and transfers the unit, calls the buyer’s receiver hook, then checks availability again, burns, calls and records execution." />
      </>,
    },
    {
      id: "helper", title: "Account for the contract as holder",
      body: <>
        <p>The receiver hook runs before exercise, even for immediate delivery. A helper can be the holder, receive execution credits and control a receipt claim while a different address receives the NFT.</p>
        <Note kind="warn">Record the authorized caller for each claim and provide a deliberate credit withdrawal path. A generic helper that cannot withdraw can strand credited ETH. Reject unexpected positions before returning if you cannot manage them.</Note>
      </>,
    },
  ],
};

const clients: Doc = {
  slug: "guides/clients", group: "Guides", title: "Integrate a client",
  lead: "Separate what the index discovered, what the contracts currently report, what the user reviewed and what the transaction achieved.",
  sections: [
    {
      id: "read", title: "Read a consistent position",
      body: <>
        <p>Pin the chain, Market, expected runtime hashes and applicable NFT contracts. Read each group at one block. The <C>native</C> export from <C>@market/protocol</C> provides V1 reads and transaction plans.</p>
        <Table head={["Step", "Read or plan"]} rows={[
          ["Inspect", "inspectNativeAction, discoverNativeNFT, nativeOrder, nativeOrders"],
          ["Buy or exercise", "planNativeBuy, planNativeExecution"],
          ["Accept a bid", "planNativeSell with the reviewed total minimum"],
          ["Issue, post, edit or cancel", "planNativeOperation"],
          ["Credits and claims", "inspectNativeCredits, inspectNativeReceipt"],
        ]} />
        <p>Open <C>/action/&lt;decimal ID&gt;</C> for one Action or <C>/receipt/&lt;decimal ID&gt;</C> for an execution record. Keep IDs, quantities and wei as full-width integers. A JavaScript number can lose precision.</p>
      </>,
    },
    {
      id: "review", title: "Protect the reviewed amounts",
      body: <>
        <ol>
          <li>Quote the selected maker and quantity with the real seller and buyer. Read <C>salePayouts</C> and reconcile each recipient and amount against gross minus net. A failed payout read blocks review.</li>
          <li>For an ask, default to the reviewed net divided by quantity, rounded down to whole wei per unit. Show the full-order estimate separately. For <C>sell</C>, protect the reviewed total. Require explicit confirmation if the floor is zero.</li>
          <li>Show execution cost separately. Save chain, sender, Market, ID, order ID, quantity, beneficiary, exact call and value. For a replacement save the prior unfilled quantity too.</li>
          <li>Refresh before signing. Require a new review if the quote or selected order changes. Never silently lower the minimum or replace the approved remaining quantity.</li>
        </ol>
      </>,
    },
    {
      id: "simulate", title: "Simulate and verify",
      body: <>
        <p>Use <C>simulateNative</C> with the exact sender, destination, calldata and value. Record preparation and simulation blocks separately. Estimate gas with room for required policy reads. A prior receipt’s gas usage can be too low.</p>
        <p>Simulation reserves nothing. Confirm the expected transaction on the selected chain. Check ERC721 ownership, account balances, unfilled quantities and Payments credits where relevant. For an arbitrary target, verify the intended effect independently of the receipt hash.</p>
        <p><A href="/native-preview">Native preview</A> is the read-only path for inspecting terms, calldata and simulations.</p>
      </>,
    },
  ],
};

const indexing: Doc = {
  slug: "guides/indexing", group: "Guides", title: "Index activity",
  lead: "Use events to find candidates and reconstruct history. Read the contracts again before presenting a fill or a withdrawal.",
  sections: [
    {
      id: "events", title: "Apply logs in order",
      body: <>
        <p>Scope records by chain and emitting contract. Keep block hash, transaction position and log index so replaced blocks can be rolled back. Only accept the selected Market and its Payments vault as sources for these events.</p>
        <Table head={["Event", "Update"]} rows={[
          ["Created", "Record ID, issuer, initial owner and commitment. Read spec() from actionOf(id)."],
          ["TransferSingle / TransferBatch", "Update ERC1155 holdings and supply, including issuance, burns and receipt claims. Avoid counting Traded as another transfer."],
          ["AskSet / AskRemoved", "Replace or remove the seller’s ask. Read askOf for its minimum, which AskSet omits."],
          ["BidSet / BidCanceled", "Replace the bidder’s full position or clear it. Replacement emits no cancellation. Recompute its escrow contribution."],
          ["Traded", "Reduce the matched bid if againstBid is true, otherwise the ask. Remove a filled order. Partial fills keep their ID."],
          ["Executed / ReceiptClaimed", "Index the call and link a nonzero receipt ID to the holder. Record claim separately from current collectible ownership."],
          ["Credited / Withdrawn", "Apply each vault credit or debit once. Trade amounts and escrow reductions describe the same settlement."],
        ]} />
      </>,
    },
    {
      id: "refresh", title: "Refresh state that can change silently",
      body: <>
        <p>A deadline can pass without a Market event. A collection can change custody or royalty terms. A grant can be revoked. Recheck <C>live</C>, availability and the named order. Keep unfilled bids visible to the bidder after trading ends.</p>
        <p>For repeated executions in one transaction, distinguish logs by position. Reconcile balances and order quantities from contract reads at a consistent block. A receipt’s current owner may differ from both the exercising holder and the beneficiary.</p>
      </>,
    },
  ],
};

export const guides: Doc[] = [actions, composing, clients, indexing];
