import { A, C, Code, Fn, Note, Table, type Doc } from "../ui";
import { Diagram } from "./diagram";
import routing from "../diagrams/eth-routing.svg";
import fees from "../diagrams/fee-policy.svg";

const market: Doc = {
  slug: "reference/market", group: "Contract reference", title: "Market",
  lead: "Market is the ERC1155 ledger and entry point for issuance, orders, execution and collectible claims. Every Action has its own address.",
  sections: [
    {
      id: "create", title: "Issue a right",
      body: <>
        <Fn sig="create(Spec spec, address owner) returns (uint256 id)" who="Issuer">
          <p>Deploy an Action and issue the entire supply to the initial holder. The issuer is the caller. No ETH accompanies creation. The target supplies authority separately. See the <A href="/docs/reference/actions">15 Spec fields</A>.</p>
        </Fn>
        <Fn sig="createAndAsk(Spec spec, address owner, uint256 price, uint256 minNetPerUnit) returns (uint256 id)" who="Issuer">
          <p>Issue and list the entire supply in one transaction. The issuer sets the initial ask without a separate owner consent check. The holder receives sale proceeds and can replace or cancel the ask. Required availability must already hold.</p>
        </Fn>
        <p><C>creationNonce(issuer)</C> advances once per issuance. <C>predictAction(issuer, owner, spec, nonce)</C> predicts a plain creation. <C>predictListedAction(issuer, owner, spec, nonce, price, minNetPerUnit)</C> also binds the initial ask. Use the matching predictor only when necessary.</p>
        <Note kind="warn">A prediction does not reserve an address. If the issuer’s nonce advances, a separate deposit to the predicted address can be lost.</Note>
      </>,
    },
    {
      id: "ledger", title: "Read and transfer units",
      body: <>
        <Table head={["Read", "Meaning"]} rows={[
          ["isAction(id), actionOf(id)", "Check registration and resolve the Action. actionOf rejects unknown IDs."],
          ["balanceOf(account, id)", "Units the account actually holds."],
          ["totalSupply(id)", "Outstanding units, including expired ones. For a known receipt, one means claimed."],
          ["live(id)", "A registered Action with remaining supply before any deadline. Check external authority independently."],
          ["busy(id)", "Operation in progress for this ID. A burn during execution is provisional."],
          ["uri(id), defaultURI(id)", "Token metadata and its built-in fallback. Rendering does not decide ownership."],
        ]} />
        <p>Use standard ERC1155 transfers, batch transfers and operator approvals. Positive outgoing transfers remove the sender’s ask. Incoming units leave the recipient’s ask alone. A direct transfer collects no sale deductions and does not exercise the Action.</p>
        <p>Only the holder can exercise. Market rejects unit recipients that are zero, Market, its Payments vault, its Action implementation or one of its registered Actions. Sending to an address before registration can still strand units.</p>
      </>,
    },
    {
      id: "execute", title: "Use the right",
      body: <>
        <Fn sig="execute(uint256 id, uint256 q, address beneficiary, uint256 number) payable returns (uint256 receiptId)" who="Holder">
          <p>Send exactly <C>action.executionValue(q)</C>. Market checks balance, liveness and availability. A consumable burns q units before the target call and clears the holder’s ask. A reusable preserves both. Failure reverts the call and any burn.</p>
        </Fn>
        <p>One call can consume several units. At rest, original supply minus outstanding supply counts consumed units. <A href="/docs/reference/order#fill">Buy and execute</A> can combine acquisition and use.</p>
      </>,
    },
    {
      id: "receipts", title: "Read and claim a receipt",
      body: <>
        <Fn sig="receipts(uint256 receiptId) view returns (uint256 actionId, address holder, address beneficiary, uint256 quantity, bytes32 resultHash)">
          <p>One record per successful consumable invocation. A zero source ID means unknown. The return hash commits to the target’s returned bytes. The chosen number and actual effect need separate evidence.</p>
        </Fn>
        <Fn sig="claimReceipt(uint256 id, address recipient)" who="Exercising holder">
          <p>Mint one transferable ERC1155 collectible to the recipient. Retry a rejected claim separately. A claim survives expiry and exhaustion. The collectible carries no credit, invocation rights or native orders.</p>
        </Fn>
        <p>Receipt IDs start at <C>1 &lt;&lt; 160</C>. Read the return value or match the Market’s <C>Executed</C> event by Action ID, holder and beneficiary. Reusable calls return zero. A known unclaimed record has zero supply.</p>
      </>,
    },
  ],
};

const orders: Doc = {
  slug: "reference/order", group: "Contract reference", title: "Orders and fills",
  lead: "A listing is an ask. An offer is a funded bid on a specific Action. Orders stay independent, even if their prices cross.",
  sections: [
    {
      id: "discovery", title: "Find an order",
      body: <>
        <Code>{`
struct Order {
    uint256 quantity;
    uint256 price;
    uint256 minNetPerUnit;
    uint256 orderId;
}
        `}</Code>
        <p><C>bestAsk(id)</C> and <C>bestBid(id)</C> return a maker and order. Rank by lowest ask or highest bid per unit, then earliest order ID. A zero maker means empty, unknown, expired or exhausted. A zero-price ask is valid.</p>
        <p>Use <C>askOf(id, seller)</C> and <C>bidOf(id, bidder)</C> for stored positions, even after trading stops. Page with <C>sellers(id, cursor, limit)</C> or <C>bidders(id, cursor, limit)</C>, starting at zero. Read up to 64 makers at a time in heap order. A zero next cursor ends the scan. Pin the block as positions can move.</p>
        <p>The best price may have insufficient quantity, a failed availability check or a receiver that rejects tokens. Use the named order you intend to fill.</p>
      </>,
    },
    {
      id: "post", title: "Post, edit or cancel",
      body: <>
        <Fn sig="ask(uint256 id, uint256 q, uint256 price, uint256 minNetPerUnit)" who="Holder">
          <p>Create or replace your ask. The proceeds requirement is quantity filled times minimum per unit. A partial fill keeps the remaining quantity under the same order ID. <C>cancelAsk(id)</C> removes the ask without transferring assets.</p>
        </Fn>
        <Fn sig="bid(uint256 id, uint256 q, uint256 price) payable" who="Bidder">
          <p>Post one new bid per account and Action. Send exactly q times the positive unit price. The quantity cannot exceed outstanding supply when posted. The ETH remains in Market escrow.</p>
        </Fn>
        <Fn sig="replaceBid(uint256 id, uint256 expectedOrderId, uint256 expectedRemaining, uint256 quantity, uint256 price) payable" who="Bidder">
          <p>Use the order ID and unfilled quantity reviewed by the bidder. A partial fill changes the quantity and invalidates the edit, even when the ID is unchanged. Replacement resets priority. Send only an increase. A reduction becomes withdrawable credit.</p>
        </Fn>
        <p>Suppose a 10-unit bid at 1 ETH fills three units. The bidder reviewed seven remaining units at the same price and wants nine. Use the saved ID and quantity. Reading fresh values inside the edit would discard that protection.</p>
        <Code>{`
market.replaceBid{value: 2 ether}(
    id, reviewedOrderId, 7, 9, 1 ether
);
        `}</Code>
        <Table head={["From 7 ETH escrow", "Additional ETH", "Released credit"]} rows={[
          ["9 units at 1 ETH", "2", "0"], ["4 units at 1 ETH", "0", "3"], ["Cancel the remainder", "0", "7"],
        ]} />
        <p>Each row starts with the same 7 ETH. <C>cancelBid(id)</C> works even after expiry or exhaustion. Withdraw the resulting credit from <A href="/docs/reference/payments">Payments</A>.</p>
      </>,
    },
    {
      id: "fill", title: "Quote and settle",
      body: <>
        <p><C>quoteBuy(id, seller, buyer, q)</C> and <C>quoteSell(id, seller, bidder, q)</C> return total gross, seller net and order ID. Use the actual parties. A quote neither reserves liquidity nor guarantees receiver acceptance.</p>
        <Fn sig="buy(uint256 id, address seller, uint256 q, uint256 orderId, uint64 validUntil) payable">
          <p>Send exact quoted gross to buy q units. A separate later exercise can fail without undoing this sale.</p>
        </Fn>
        <Fn sig="buyAndExecute(uint256 id, address seller, uint256 q, uint256 orderId, uint64 validUntil, uint256 useUnits, address beneficiary, uint256 number) payable returns (uint256 receiptId)">
          <p>Buy q and use between one and q in a single invocation. Send gross plus the exact execution cost. A consumable leaves q minus used units from this purchase. A reusable leaves all q. Failed execution reverses the purchase.</p>
        </Fn>
        <Fn sig="sell(uint256 id, address bidder, uint256 q, uint256 orderId, uint256 minNet, uint64 validUntil)">
          <p>Accept a bid using the named bidder’s escrow. Protect the total seller net for this fill. The bidder receives units. This removes the seller’s ask, even for a partial sale.</p>
        </Fn>
        <Note>A nonzero <C>validUntil</C> includes that last second for one transaction. A nonzero Action <C>deadline</C> stops native trading and execution at that second. Zero removes the respective limit. Orders have no separate expiry.</Note>
      </>,
    },
  ],
};

const action: Doc = {
  slug: "reference/actions", group: "Contract reference", title: "Action and Spec",
  lead: "An Action commits to one target, one function selector and up to eight 32-byte arguments. Only Market can make it perform that call.",
  sections: [
    {
      id: "spec", title: "Immutable terms",
      body: <>
        <Code>{`
enum Source { Fixed, Self, Holder, Beneficiary, Units, Number }
struct Word { Source source; bytes32 value; }
struct Spec {
    address target;
    bytes32 targetHash;
    bytes4 selector;
    Word[] words;
    uint256 minNumber;
    uint256 maxNumber;
    uint256 supply;
    uint256 maxUnits;
    bool consumable;
    uint64 deadline;
    uint256 valuePerUnit;
    address surplusTo;
    address policy;
    bytes32 policyHash;
    bytes policyConfig;
}
        `}</Code>
        <p><C>spec()</C> returns all terms. <C>issuer()</C> identifies the creator. <C>commitment()</C> hashes the ABI encoding of creation chain ID, Market, Action, issuer and Spec. <C>id()</C> returns the numeric Action address.</p>
        <ul>
          <li>Pin deployed target code using its runtime hash. A hash cannot freeze proxy implementations, permissions or external state.</li>
          <li>Set positive supply and a positive maximum per invocation no larger than supply. Choose <C>consumable</C> explicitly. False means reusable.</li>
          <li>Use a future deadline in Unix seconds or zero for perpetual use. <C>expired()</C> checks time alone.</li>
          <li>Set wei per unit and a fixed valid surplus destination. The maximum invocation cost must fit uint256.</li>
          <li>For a policy, pin its runtime hash and supply at most 512 configuration bytes. For a plain Action use zero address, zero hash and empty bytes.</li>
        </ul>
      </>,
    },
    {
      id: "words", title: "Resolve the arguments",
      body: <>
        <Table head={["Source", "Value at execution"]} rows={[
          ["0 · Fixed", "Literal bytes32, such as a token ID"],
          ["1 · Self", "Address of the Action calling the target"],
          ["2 · Holder", "Account exercising the units through Market"],
          ["3 · Beneficiary", "Address selected by the holder"],
          ["4 · Units", "Quantity used in this invocation"],
          ["5 · Number", "One unsigned integer between the inclusive bounds"],
        ]} />
        <p>Only Fixed can store a nonzero literal. At most one Number word is allowed. Without one, both bounds and the supplied number must be zero. The Action concatenates the selector and resolved words. Check that those bytes match the target’s actual ABI.</p>
      </>,
    },
    {
      id: "preview", title: "Inspect a possible call",
      body: <>
        <Fn sig="preview(Context c) view returns (bytes)">
          <p>Pass holder, beneficiary, units and number in that order. The result is target calldata. Supply a nonzero holder and a quantity between one and maxUnits. A beneficiary cannot be zero, Market, Payments or the Action itself. Preview does not establish ownership, availability or authorization. A single preview can hide a difference between a fixed and a selectable recipient.</p>
        </Fn>
        <p><C>executionValue(q)</C> gives the exact wei to send for q units. <C>requireAvailable()</C> checks target code and the optional policy independently of supply and time. Without a policy, external authority remains unknown.</p>
      </>,
    },
  ],
};

const payments: Doc = {
  slug: "reference/payments", group: "Contract reference", title: "Payments and ETH",
  lead: "Market holds unfilled bid escrow. Payments holds settled credits. A holder funds execution separately from the purchase.",
  sections: [
    {
      id: "movement", title: "Where ETH goes",
      body: <>
        <Diagram src={routing} alt="Market settles trades and canceled bids into Payments. The Action sends the use cost to its target. ETH returned during the call credits the holder. Other ETH goes to surplusTo on sweep." />
        <p>Read <C>market.totalBidEscrow()</C> for unspent bids and <C>market.payments().totalCredits()</C> for settled liabilities. Forced ETH does not create a credit in either ledger.</p>
      </>,
    },
    {
      id: "withdraw", title: "Deposit and withdraw",
      body: <>
        <Fn sig="depositFor(address to) payable">
          <p>Credit the named recipient with the ETH sent. The recipient controls withdrawal. A deposit grants no execution right and cannot be recalled by the sender.</p>
        </Fn>
        <Fn sig="withdraw(address to, uint256 amount)">
          <p>Only the credited caller can debit its balance. Check <C>creditOf(account)</C> first. A failed payment reverts, leaving the credit available. Choose a destination that can receive ETH.</p>
        </Fn>
        <p><C>validRecipient(to)</C> excludes zero, Payments itself and Market. A valid address can still lack a way to withdraw. Check contract recipients carefully.</p>
      </>,
    },
    {
      id: "surplus", title: "Execution proceeds and surplus",
      body: <>
        <p>The Action forwards the full execution payment. After successful verification, the increase above its pre-existing ETH balance credits the exercising holder, even if the target delivers an asset to someone else.</p>
        <p>Earlier ETH, including amounts received in a purchase hook, and ETH arriving after execution stay with the Action. Anyone can call <C>market.sweepSurplus(id)</C> while idle, even after expiry or exhaustion. The entire remaining ETH balance becomes credit for the fixed <C>surplusTo</C>. This cannot recover tokens or existing credits.</p>
      </>,
    },
  ],
};

const policy: Doc = {
  slug: "reference/periphery", group: "Contract reference", title: "NFTs and policies",
  lead: "An optional policy supplies application checks and deductions. The bundled NFT policy handles custody, delivery and proceeds for one ERC721.",
  sections: [
    {
      id: "listing", title: "NFTListings and NFTPolicy",
      body: <>
        <Fn sig="list(IERC721 nft, uint256 tokenId, uint16 expectedFeeBps, uint256 price, uint256 minimumNet) returns (uint256 id)" who="ERC721 owner">
          <p>After approval, the helper deposits to the predicted address, calls <C>createAndAsk</C> and verifies discovery. The helper issues the Action. The NFT owner receives the unit and proceeds of the initial sale, and remains the fixed surplus recipient.</p>
        </Fn>
        <p>A direct seller can instead create the matching Action, transfer the NFT to it, then call <C>ask</C>. Separate transactions can stop partway. For the standard policy the Action is perpetual, consumes one unit, costs zero to execute and calls <C>transferFrom(Self, Beneficiary, Fixed(tokenId))</C>.</p>
        <p>For direct issuance, set <C>policy</C> to the trusted NFTPolicy, pin its runtime hash and set <C>policyConfig</C> to <C>abi.encode(expectedFeeBps)</C>. This is a 32-byte encoding of the current uint16 rate from <C>feePolicy.currentFee()</C>. Set both supply and maxUnits to one.</p>
        <p><C>actionForToken(collection, tokenId)</C> resolves the current owner to a matching live Action. A successful owner read without a match returns zero. A failed owner read reverts. The policy checks ownership before and after delivery. The result depends on the collection’s behavior.</p>
      </>,
    },
    {
      id: "checks", title: "What a policy can check",
      body: <>
        <Table head={["Method", "Role"]} rows={[
          ["validate", "Accept the Action’s immutable terms at issuance."],
          ["available", "Check current authority or custody."],
          ["verify", "Check the target outcome after the call."],
          ["payouts", "Return up to two native deductions. The seller gets the remainder subject to the minimum."],
          ["royaltyInfo", "Quote an external royalty. This query moves no ETH."],
        ]} />
        <Code>{`
interface IPolicy {
    function validate(address action) external view returns (bool);
    function available(address action) external view returns (bool);
    function verify(address action, Context calldata context, bytes32 resultHash)
        external view returns (bool);
    function payouts(address action, uint256 units, uint256 gross)
        external view returns (Payout[2] memory);
    function royaltyInfo(address action, uint256 gross)
        external view returns (address, uint256);
}
        `}</Code>
        <p><C>Context</C> contains holder and beneficiary addresses followed by uint256 units and number. Each <C>Payout</C> pairs an address recipient with a uint256 amount in wei. Unused payouts have zero amount. A sale reverts if deductions exceed gross or a positive payout targets an invalid Payments recipient.</p>
        <p>Action uses bounded read-only calls. Missing, malformed or rejected required responses can stop an operation. Review what the policy actually checks. No policy can establish that arbitrary external code is honest.</p>
      </>,
    },
    {
      id: "fees", title: "Application fees and royalties",
      body: <>
        <Diagram src={fees} alt="Rate sets the fee for new NFT Actions. Native sales credit Income at the stored rate and the royalty recipient at the collection’s current quote." />
        <p>Market has no mandatory fee. For standard NFT sales, <C>salePayouts</C> applies the issuance rate first, then caps the collection’s current ERC2981 royalty at the remaining gross. Unsupported royalties yield zero. A malformed response from a collection claiming support can prevent a fill.</p>
        <p>The reusable Rate Action sets 0 to 100 basis points for new issuances. The fee rounds down to whole wei. Reselling a delivery unit retains its original rate. Delivering the NFT and listing it again creates a new Action. The reusable Income holder can withdraw a chosen amount of the Income Action’s credit, even while listed.</p>
        <p><C>market.royaltyInfo(id, salePrice)</C> reports the policy’s external quote for a live Action. The NFT quote excludes the application fee and is capped at sale price. External payment is voluntary. Unknown IDs, expired or exhausted Actions and receipts return zero.</p>
      </>,
    },
  ],
};

const deployment: Doc = {
  slug: "deployments", group: "Resources", title: "Contract identities",
  lead: "Identify a Market by its chain, address and runtime code. An Action ID or an NFT name alone cannot identify a deployment.",
  sections: [
    {
      id: "contracts", title: "Network and addresses",
      body: <>
        <p>This page lists no public V1 addresses. For a local deployment, start with the chain ID, addresses and runtime hashes from your deployment record.</p>
        <ol>
          <li>Check <C>eth_chainId</C> on the RPC connection you will use to sign.</li>
          <li>At one block, read <C>eth_getCode</C> for each contract. Reject empty code. Compare the Keccak-256 hash of the returned bytes to the expected deployed runtime hash, including immutable values.</li>
          <li>Read the contract links below on the same chain. Stop before approving or paying if any identity differs.</li>
        </ol>
      </>,
    },
    {
      id: "links", title: "Trace the contract links",
      body: <>
        <Table head={["Start here", "Read", "Check"]} rows={[
          ["Market", "payments(), implementation()", "Payments.market() and the Action implementation’s market() both identify Market."],
          ["Market", "metadata(), metadataHash()", "If configured, the metadata runtime matches its hash. Metadata.artwork() and artworkHash() identify the renderer."],
          ["NFTListings", "market(), policy()", "Approve this helper only for the intended Market and NFTPolicy."],
          ["NFTPolicy", "market(), feePolicy(), income()", "The FeePolicy uses the same Market. Its currentFee() reports the application rate and the same Income address."],
          ["FeePolicy", "initialized(), incomeId(), rateId()", "Both roles are issued. Read current unit balances to determine who controls them."],
        ]} />
        <p>Market creates Payments and the shared Action implementation in its constructor. Each issuance creates its own Action with embedded terms. Resolve the instance with <C>market.actionOf(id)</C>, then check <C>spec()</C> and <C>commitment()</C>. Send assets only to the intended instance.</p>
      </>,
    },
    {
      id: "authority", title: "Check the specific right",
      body: <p>Matching code cannot establish current custody, a grant, or an order. For an NFT, check <C>ownerOf</C> and <C>actionForToken</C>. For another target, read its authority and current state. <A href="/docs/guides/clients">Simulate the exact transaction</A> and verify the resulting state.</p>,
    },
  ],
};

export const references: Doc[] = [market, orders, action, payments, policy, deployment];
