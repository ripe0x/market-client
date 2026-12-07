import { A, C, Code, Note, Table, type Doc } from "../ui";

export const clients: Doc = {
  slug: "guides/clients",
  group: "Guides",
  title: "Building a client",
  lead: "Every user flow a marketplace front end needs, the call behind it, and what to check before you show or send anything.",
  sections: [
    {
      id: "trust",
      title: "Treat every address as untrusted",
      body: (
        <>
          <p>Before you render an order from an index, a URL or user input, verify it on chain:</p>
          <ol>
            <li>
              <C>Market.isOrder(addr)</C> is true. Anything else is not an order of this Market.
            </li>
            <li>
              <C>order.action()</C> is an action you support, and <C>order.actionCodehash()</C> equals that
              action&apos;s deployed code hash.
            </li>
            <li>
              Decode <C>order.config()</C> with that action&apos;s view (<C>saleConfigOf</C>, <C>bidConfigOf</C>,{" "}
              <C>configOf</C>), and read <C>state()</C>, <C>isLive()</C>, <C>deadline()</C> and <C>owner()</C>.
            </li>
          </ol>
          <Note>
            <p>
              The deployed Market only creates clones of its own Order implementation, but an order&apos;s action is
              whatever its issuer chose. A clone bound to an unknown action can do anything that action allows with
              what the order holds.
            </p>
          </Note>
        </>
      ),
    },
    {
      id: "flows",
      title: "Flows and their calls",
      body: (
        <Table
          head={["Flow", "Approve", "Call"]}
          rows={[
            ["List an NFT", "NFT → ExchangeAction", "Market.create(SaleConfig spec, owner)"],
            ["List many", "setApprovalForAll → ExchangeAction", "Market.createMany(specs, owner) (no ETH)"],
            ["Change price", "—", "ExchangeAction.setAsk(order, schedule, expiry, maxRoyaltyBps)"],
            ["Take off sale, keep order", "—", "ExchangeAction.cancelAsk(order)"],
            ["Cancel and get the NFT back", "—", "order.cancel() then order.release(me, \"\")"],
            ["Buy the NFT", "—", "order.execute(BuyAndClaim, recipient, maxPrice, 0) with value"],
            ["Buy the listing (order stays live)", "—", "order.execute(Buy, recipient, maxPrice, 0) with value"],
            ["Claim the NFT out of an order you own", "—", "order.execute(Claim, recipient, 0, 0)"],
            ["Make an offer", "—", "Market.create(BidConfig spec, owner) with the budget as value"],
            ["Top up an offer", "—", "send ETH to the bid order"],
            ["Accept an offer", "NFT → ExchangeAction", "bidOrder.execute(tokenId, minProceeds, proceedsTo)"],
            ["Withdraw an ended offer", "—", "order.cancel() if live, then order.withdrawSurplus(me, amount)"],
            ["Close an expired order", "—", "order.finalizeExpiry() (anyone)"],
          ]}
        />
      ),
    },
    {
      id: "prices",
      title: "Showing prices",
      body: (
        <>
          <p>
            A sale has an asking price only while the account that set it owns the order&apos;s Actions token. Read it
            with <C>askOf(order)</C>, which returns the schedule, the seller, the ask&apos;s own expiry, whether it is{" "}
            <C>active</C>, and the seller&apos;s royalty limit. Show nothing as for sale unless <C>active</C> is true.
          </p>
          <p>
            Prices move linearly from <C>startPrice</C> at <C>startTime</C> to <C>endPrice</C> at <C>endTime</C>, then
            hold. <C>priceAt(schedule, t)</C> gives the exact on-chain value. For a falling price, send{" "}
            <C>maxPrice</C> equal to the price you showed and the same amount as value: the buyer pays the price at
            inclusion and the rest is refunded.
          </p>
          <p>
            <C>quote(order, input)</C> returns price, fee, royalty and proceeds. It is advisory: it does not check
            custody, funding, approvals, remaining executions or liveness.
          </p>
        </>
      ),
    },
    {
      id: "money",
      title: "Where the money goes",
      body: (
        <>
          <Table
            head={["Part", "Rule"]}
            rows={[
              ["price", "All the buyer spends. Excess value is refunded to the executing account."],
              ["fee", "price × feeBps / 10,000, rounded down. feeBps is snapshotted at activation, at most maxFeeBps and at most 100."],
              ["royalty", "The NFT's ERC-2981 answer, capped at price − fee. A reverting lookup, a nonzero royalty with no receiver, or a receiver that is a Market order reverts."],
              ["proceeds", "price − fee − royalty, to the owner of the sale order's Actions token at the moment of sale."],
            ]}
          />
          <p>At 1 ETH with a 1% fee and a 5% royalty: seller 0.94, royalty 0.05, fee 0.01.</p>
          <p>
            A sale also refuses a royalty above the seller&apos;s limit (<C>RoyaltyAboveLimit</C>). A bid seller protects
            itself with <C>minProceeds</C>.
          </p>
        </>
      ),
    },
    {
      id: "nested",
      title: "Listings of listings",
      body: (
        <p>
          A sale or bid may name another order&apos;s Actions token as its NFT. A buyer then receives the inner
          order&apos;s Actions token and can claim the NFT inside it. The royalty is the underlying NFT&apos;s, read
          through every level of nesting, and is paid once per sale: claims pay none. A sale of an Actions token must
          use <C>BuyAndClaim</C> (<C>Buy</C> reverts <C>ClaimRequired</C>). Use <C>minActionTimeLeft</C> to refuse an
          inner order about to expire.
        </p>
      ),
    },
    {
      id: "errors",
      title: "Errors worth translating",
      body: (
        <Table
          head={["Error", "Show"]}
          rows={[
            [<C key="1">NotForSale</C>, "The current owner has no active asking price."],
            [<C key="2">AboveMaxPrice</C>, "The price rose above what the buyer allowed."],
            [<C key="3">Underpaid</C>, "Value sent is below the price."],
            [<C key="4">RoyaltyAboveLimit</C>, "The collection raised its royalty above the seller's limit."],
            [<C key="5">BelowMinProceeds</C>, "Accepting would pay less than the seller allowed."],
            [<C key="6">InsufficientFunds</C>, "The offer does not hold enough ETH."],
            [<C key="7">OwnerBuys</C>, "The owner cannot buy its own listing; it can Claim."],
            [<C key="8">DeadlinePassed</C>, "The order has expired."],
            [<C key="9">Busy</C>, "The order is mid-operation in this transaction."],
          ]}
        />
      ),
    },
  ],
};

export const indexing: Doc = {
  slug: "guides/indexing",
  group: "Guides",
  title: "Reading and indexing",
  lead: "Which events to follow, which state to read, and why an event log alone is never the current truth.",
  sections: [
    {
      id: "events",
      title: "Events to follow",
      body: (
        <Table
          head={["Contract", "Event", "When"]}
          rows={[
            ["Market", "Created(order, issuer, action, spec)", "Before activation, inside create. Start here."],
            ["Order", "Activated(owner, activationTerms)", "Activation finished; the order is Live."],
            ["Order", "Executed(actor, suppliedValue, complete)", "Every execution."],
            ["Order", "Canceled(owner) / Expired()", "Termination without execution."],
            ["Order", "Released, Credited, CreditWithdrawn, SurplusWithdrawn", "Cleanup and payouts."],
            ["Actions", "Transfer", "Owner changes, mint at activation, burn at cancel or expiry."],
            ["Actions", "MetadataUpdate(id) / BatchMetadataUpdate", "ERC-4906: status changed at execution / renderer changed."],
            ["ExchangeAction", "Exchanged(order, tokenId, side, actor, nftRecipient, proceedsTo, price, fee, royalty)", "Every sale and accepted offer."],
            ["ExchangeAction", "AskSet / AskCanceled / Claimed", "Asking prices and claims."],
            ["ReservedAction", "ActionPerformed(order, actor, target, price)", "A reserved operation ran."],
          ]}
        />
      ),
    },
    {
      id: "read-state",
      title: "What events do not tell you",
      body: (
        <>
          <ul>
            <li>ETH sent straight to an order (bid top-ups) emits nothing from the order. Read the balance.</li>
            <li>A deadline passes without a transaction. Compare <C>deadline()</C> with the block time.</li>
            <li>An asking price stops applying when the Actions token moves, without an ExchangeAction event.</li>
            <li>FeeConfig and royalty answers can change between your read and the fill.</li>
          </ul>
          <p>
            Before showing or filling, read at one block: <C>state()</C>, <C>isLive()</C>, <C>owner()</C>,{" "}
            <C>freeBalance()</C>, <C>askOf(order)</C>, <C>executions(order)</C> for bids, the held NFT&apos;s{" "}
            <C>ownerOf</C>, and <C>quote</C>.
          </p>
        </>
      ),
    },
    {
      id: "recovery",
      title: "Recovery without an indexer",
      body: (
        <p>
          All commitments and the residual stay readable after an order ends, and after its Actions token is burned.
          With only an order address and the Market address, a client can authenticate it (<C>isOrder</C>), decode it,
          and offer the residual its <C>release</C> and <C>withdrawSurplus</C>.
        </p>
      ),
    },
    {
      id: "metadata",
      title: "Token metadata",
      body: (
        <p>
          <C>Actions.tokenURI(id)</C> returns the metadata source&apos;s JSON, or the built-in <C>defaultURI(id)</C> if the
          source is unset, reverts, answers empty or runs out of gas. Both carry a <C>status</C> trait: live, busy,
          expired or executed. Expired is a function of the clock, so refresh cached metadata at the deadline as well
          as on ERC-4906 events.
        </p>
      ),
    },
  ],
};

export const composing: Doc = {
  slug: "guides/composing",
  group: "Guides",
  title: "Composing contracts",
  lead: "Contracts can create, own, buy and resell orders. These are the rules that keep that safe.",
  sections: [
    {
      id: "create",
      title: "Creating orders from a contract",
      body: (
        <>
          <p>
            The caller of <C>create</C> is the issuer: assets come from it. Pass a user as <C>owner</C> to create an
            order on their behalf, which is how an app lists for its user. The config&apos;s asking price belongs to that
            owner.
          </p>
          <Code>{`Order order = market.create{value: budget}(
    OrderSpec({action: address(exchange), deadline: 0, config: abi.encode(cfg)}),
    user // owner of the Actions token; address(0) = this contract
);`}</Code>
        </>
      ),
    },
    {
      id: "buy",
      title: "Buying inside your own transaction",
      body: (
        <>
          <p>
            A contract executes like anyone else. Check the outcome by state, not by trusting return data. FillVerifier
            does this for any account:
          </p>
          <Code>{`fillVerifier.snapshot(address(nft), abi.encodeCall(IERC721.balanceOf, (address(this))));
order.execute{value: price}(abi.encode(ExchangeAction.SaleMode.BuyAndClaim, address(this), price, uint64(0)));
fillVerifier.requireIncrease(address(nft), abi.encodeCall(IERC721.balanceOf, (address(this))), 1);`}</Code>
          <Note kind="warn">
            <p>
              Native delivery uses <C>transferFrom</C>: <C>onERC721Received</C> is not called. If your contract is the
              recipient, make sure it can move the NFT and the Actions token afterwards.
            </p>
          </Note>
          <p>
            Snapshots live in transient storage keyed by the caller, so the snapshot, execution and check must happen in
            one transaction from the same account.
          </p>
        </>
      ),
    },
    {
      id: "approvals",
      title: "Approvals",
      body: (
        <>
          <p>
            Approve the <strong>action</strong>, never an order. ExchangeAction uses an approval in exactly two places:
            moving the issuer&apos;s named NFT into its own sale order during activation, and moving the executing
            seller&apos;s named NFT to a bid order&apos;s owner. ReservedAction uses a target authorization only to
            reserve for an order on behalf of its issuer.
          </p>
          <p>
            Approving an operator for Actions tokens is economically broad: the operator can take the token and then
            act as owner of the order.
          </p>
        </>
      ),
    },
    {
      id: "holding",
      title: "Holding orders",
      body: (
        <ul>
          <li>Actions tokens are ERC-721: vaults, wrappers and other markets can hold and move them.</li>
          <li>Transfers revert while the order is not live (busy, expired) unless it has executed.</li>
          <li>
            A holder that ends up as residual must be able to call <C>release</C> and <C>withdrawSurplus</C>, or ETH and
            NFTs stay in the order.
          </li>
          <li>
            Actions implements ERC-2981 for live orders, through the order&apos;s action, under a 100,000 gas limit.
            Venues that honour it pay the underlying royalty on resale.
          </li>
        </ul>
      ),
    },
    {
      id: "reentrancy",
      title: "Reentrancy and callbacks",
      body: (
        <p>
          During an execution, payouts call receivers and collections can run code. The order&apos;s phase guard rejects
          reentry into the same order (cancel, transfer, withdraw, a second execute). Other orders stay callable. Design
          your contract so that a callback into it during a payout cannot break its own invariants.
        </p>
      ),
    },
  ],
};

export const writingActions: Doc = {
  slug: "guides/actions",
  group: "Guides",
  title: "Writing an action",
  lead: "An action is a shared contract implementing IAction. Anyone can deploy one and create orders bound to it.",
  sections: [
    {
      id: "interface",
      title: "The interface",
      body: (
        <Code>{`interface IAction {
    function onActivate(address order, bytes calldata config) external returns (bytes memory activationTerms);
    function onExecute(address actor, uint256 suppliedValue, bytes calldata config,
        bytes calldata activationTerms, bytes calldata input) external returns (bool complete, bytes memory result);
    function onRelease(address actor, address recipient, bytes calldata config,
        bytes calldata activationTerms, bytes calldata input) external returns (bytes memory result);
}`}</Code>
      ),
    },
    {
      id: "authenticate",
      title: "Authenticate every callback",
      body: (
        <>
          <p>
            Anyone can call an action directly with any arguments. Only a Market order bound to your action, in the
            matching phase, with matching readable context vouches for them. Inherit <C>ActionBase</C>:
          </p>
          <Code>{`contract MyAction is ActionBase {
    constructor(Market m) ActionBase(m) {}

    function onActivate(address order, bytes calldata config) external returns (bytes memory) {
        Order o = _activating(order);           // genuine order, phase Activating
        // bring backing in, check it by state
        return "";
    }

    function onExecute(address actor, uint256 value, bytes calldata config, bytes calldata terms, bytes calldata input)
        external returns (bool, bytes memory)
    {
        Order o = _executing(actor, value, config, terms); // phase, actor, value, config, terms all match
        _requireOwner(o, actor);                // only if owners alone may execute
        _pay(o, someone, amount);               // pays from the order's free balance
        return (true, "");                      // true completes the order
    }

    function onRelease(address actor, address recipient, bytes calldata config, bytes calldata terms, bytes calldata)
        external returns (bytes memory)
    {
        Order o = _releasing(actor, recipient, config, terms);
        return "";
    }
}`}</Code>
        </>
      ),
    },
    {
      id: "authority",
      title: "What an action can do",
      body: (
        <Table
          head={["Order function", "When", "Effect"]}
          rows={[
            [<C key="1">call(target, value, data)</C>, "Executing or Releasing (no ETH while Releasing)", "Calls out as the order, spending at most freeBalance()."],
            [<C key="2">credit(beneficiary, amount)</C>, "Executing", "Reserves ETH in the order for a beneficiary."],
            [<C key="3">transferOwnership(to)</C>, "Executing", "Moves the order's Actions token without approval."],
          ]}
        />
      ),
    },
    {
      id: "rules",
      title: "Rules the shipped actions follow",
      body: (
        <ul>
          <li>Never forward arbitrary calldata from <C>input</C> through <C>Order.call</C>.</li>
          <li>Key all state by order address.</li>
          <li>Verify outcomes by state (for example <C>ownerOf</C> after a transfer), not by return values.</li>
          <li>Never use an approval granted to an order; approvals go to the action.</li>
          <li>Owner-only actions call <C>_requireOwner</C> on every execution.</li>
          <li>Never give the issuer, owner or residual a call path through the order.</li>
        </ul>
      ),
    },
  ],
};

export const targets: Doc = {
  slug: "guides/targets",
  group: "Guides",
  title: "Reservation targets",
  lead: "Let an order sell one specific operation on your contract, such as a palette change, without your contract knowing Market exists.",
  sections: [
    {
      id: "interface",
      title: "IReservedActionTarget",
      body: (
        <>
          <p>A proposed interface for contracts that reserve one operation for one executor:</p>
          <Code>{`enum ReservationState { None, Reserved, Consumed, Released }

function reserve(address owner, address executor, bytes calldata operation, uint64 deadline, uint256 value) external;
function reservationOf(address executor) external view
    returns (bytes32 operationHash, uint64 deadline, uint256 value, ReservationState state);
function performAction(bytes calldata operation, bytes calldata input) external payable returns (bytes memory);
function releaseReservation() external;`}</Code>
        </>
      ),
    },
    {
      id: "rules",
      title: "What a target must enforce",
      body: (
        <ul>
          <li>
            <C>reserve</C>: <C>owner</C> controls the resource the operation touches, and the caller is <C>owner</C> or
            authorized by it.
          </li>
          <li>One permanent reservation per executor address.</li>
          <li>
            <C>performAction</C>: the operation hash, exact <C>msg.value</C>, its own deadline, and single use, consumed
            before effects.
          </li>
          <li>Release affects only the caller&apos;s reservation.</li>
        </ul>
        ),
    },
    {
      id: "helper",
      title: "The ReservedActionTarget helper",
      body: (
        <p>
          <C>reservations/ReservedActionTarget.sol</C> implements the bookkeeping. Inherit it and implement{" "}
          <C>_authorizeReservation</C>. <C>examples/Artwork.sol</C> is a complete target that reserves one palette or
          renderer change for an ERC-721 token&apos;s owner.
        </p>
      ),
    },
    {
      id: "trust",
      title: "Trust",
      body: (
        <Note kind="warn">
          <p>
            ReservedAction checks only that the target reports <C>Consumed</C>. It cannot check that the work happened.
            Buyers must trust the target, and clients should show only targets they have reviewed.
          </p>
        </Note>
      ),
    },
  ],
};
