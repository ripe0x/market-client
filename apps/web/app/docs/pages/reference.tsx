import { A, C, Code, Fn, Note, Table, type Doc } from "../ui";

const G = "Contract reference";

export const market: Doc = {
  slug: "reference/market",
  group: G,
  title: "Market",
  lead: "Factory and registry. Immutable: no admin, no fee, no upgrade.",
  sections: [
    {
      id: "types",
      title: "Types",
      body: (
        <Code>{`struct OrderSpec {
    address action;   // the IAction implementation
    uint64 deadline;  // exclusive Unix time; 0 never expires
    bytes config;     // opaque to the core; only the action reads it
}`}</Code>
      ),
    },
    {
      id: "functions",
      title: "Functions",
      body: (
        <>
          <Fn
            sig="function create(OrderSpec calldata spec, address owner) payable returns (Order order)"
            who="Anyone. The caller is the issuer."
            reverts={["BadDeadline", "NoActionCode", "DelegatedAction", "CloneArgumentsTooLong", "anything the action's onActivate reverts with"]}
          >
            <p>
              Deploys an order clone with <C>CREATE</C>, forwards <C>msg.value</C> to it, sets <C>isOrder</C>, emits{" "}
              <C>Created</C>, then activates it: the action&apos;s <C>onActivate</C> runs and the Actions token is minted
              to <C>owner</C> (zero means the issuer). A failing activation reverts the whole call.
            </p>
          </Fn>
          <Fn
            sig="function createMany(OrderSpec[] calldata specs, address owner) returns (Order[] memory orders)"
            who="Anyone. No ETH."
          >
            <p>Creates every spec in one call, all issued by the caller and owned by <C>owner</C>. All or nothing.</p>
          </Fn>
          <Fn sig="function isOrder(address account) view returns (bool)">
            <p>True only for orders this Market created. The only registry in the core.</p>
          </Fn>
          <Fn sig="function actions() view returns (Actions)">
            <p>The Actions ERC-721 this Market deployed.</p>
          </Fn>
          <Fn sig="function implementation() view returns (address)">
            <p>The Order implementation every order clones.</p>
          </Fn>
        </>
      ),
    },
    {
      id: "events",
      title: "Events",
      body: (
        <Fn sig="event Created(Order indexed order, address indexed issuer, address indexed action, OrderSpec spec)">
          <p>Emitted before activation, so it precedes every event the new order and its action emit.</p>
        </Fn>
      ),
    },
  ],
};

export const order: Doc = {
  slug: "reference/order",
  group: G,
  title: "Order",
  lead: "The account behind every order. Holds assets, runs the lifecycle, and lets only its bound action act through it.",
  sections: [
    {
      id: "enums",
      title: "Enums",
      body: (
        <Code>{`enum OrderState { None, Live, Completed, Canceled, Expired }
enum Phase { Idle, Activating, Executing, Releasing, Withdrawing }`}</Code>
      ),
    },
    {
      id: "commitments",
      title: "Commitments",
      body: (
        <Table
          head={["View", "Returns"]}
          rows={[
            [<C key="1">issuer()</C>, "The account that called Market.create."],
            [<C key="2">action()</C>, "The action implementation."],
            [<C key="3">actionCodehash()</C>, "The action's runtime code hash at creation. Execution reverts ActionCodeChanged if it differs."],
            [<C key="4">deadline()</C>, "Exclusive; 0 never expires."],
            [<C key="5">config()</C>, "The config bytes."],
            [<C key="6">tokenId()</C>, "The order's Actions token id: its own address as uint256."],
            [<C key="7">activationTerms()</C>, "Bytes the action returned from onActivate."],
          ]}
        />
      ),
    },
    {
      id: "views",
      title: "State views",
      body: (
        <Table
          head={["View", "Returns"]}
          rows={[
            [<C key="1">state()</C>, "OrderState."],
            [<C key="2">phase()</C>, "Phase, transient within the transaction."],
            [<C key="3">isLive()</C>, "Live, Idle and before the deadline."],
            [<C key="4">isExpired()</C>, "Finite deadline reached."],
            [<C key="5">owner()</C>, "Owner of the order's Actions token. After execution, the record's holder, who has no authority."],
            [<C key="6">residual()</C>, "The owner when the order ended. Reverts WrongState while Live."],
            [<C key="7">freeBalance()</C>, "ETH balance minus totalCredits."],
            [<C key="8">creditOf(address)</C>, "A beneficiary's credit."],
            [<C key="9">totalCredits()</C>, "Sum of all credits."],
            [<C key="10">actor(), suppliedValue(), releaseRecipient(), activationOwner()</C>, "Context of the running operation, for actions to authenticate."],
          ]}
        />
      ),
    },
    {
      id: "lifecycle",
      title: "Lifecycle",
      body: (
        <>
          <Fn
            sig="function execute(bytes calldata input) payable returns (bytes memory result)"
            who="Whoever the action accepts"
            reverts={["Busy", "WrongState", "DeadlinePassed", "ActionCodeChanged"]}
          >
            <p>
              Runs <C>onExecute</C> in phase Executing. If the action returns <C>complete</C>, the order becomes
              Completed and its Actions token stays with its owner as a record (ERC-4906 <C>MetadataUpdate</C>).
            </p>
          </Fn>
          <Fn sig="function cancel()" who="Owner" reverts={["Busy", "WrongState", "DeadlinePassed", "Unauthorized"]}>
            <p>Ends a live order before its deadline. Burns the Actions token; the owner becomes the residual.</p>
          </Fn>
          <Fn sig="function finalizeExpiry()" who="Anyone" reverts={["Busy", "WrongState", "NotExpired"]}>
            <p>Records expiry once a finite deadline has passed. Burns the Actions token.</p>
          </Fn>
          <Fn
            sig="function release(address recipient, bytes calldata input) returns (bytes memory result)"
            who="Anyone with recipient = residual; otherwise the residual"
            reverts={["Busy", "WrongState", "ZeroAddress", "Unauthorized", "ActionCodeChanged"]}
          >
            <p>Runs <C>onRelease</C> in phase Releasing. What it returns is the action&apos;s rule; a sale returns its NFT.</p>
          </Fn>
        </>
      ),
    },
    {
      id: "withdrawals",
      title: "Withdrawals",
      body: (
        <>
          <Fn sig="function withdrawSurplus(address recipient, uint256 amount)" who="Residual" reverts={["Busy", "Unauthorized", "ZeroAddress", "EncumberedBalance", "TransferFailed"]}>
            <p>Sends free ETH from an ended order.</p>
          </Fn>
          <Fn sig="function withdrawCredit(address recipient)" who="A beneficiary, for itself" reverts={["Busy", "ZeroAddress", "TransferFailed"]}>
            <p>Sends the caller&apos;s whole credit to <C>recipient</C>. No-op when zero.</p>
          </Fn>
          <Fn sig="function releaseCredit(address beneficiary)" who="Anyone" reverts={["Busy", "TransferFailed"]}>
            <p>Pays a beneficiary its whole credit.</p>
          </Fn>
          <p>
            Each debits before sending, runs in phase Withdrawing, and restores the liability on failure. An ETH transfer
            still calls the receiver&apos;s code.
          </p>
        </>
      ),
    },
    {
      id: "action-authority",
      title: "Action authority",
      body: (
        <>
          <Fn sig="function call(address target, uint256 value, bytes calldata data) returns (bytes memory)" who="Bound action, while Executing or Releasing" reverts={["Unauthorized", "EncumberedBalance"]}>
            <p>Calls out as the order. No ETH while Releasing; <C>value</C> at most <C>freeBalance()</C>. Bubbles reverts.</p>
          </Fn>
          <Fn sig="function credit(address beneficiary, uint256 amount)" who="Bound action, while Executing">
            <p>Reserves <C>amount</C> of free ETH for <C>beneficiary</C>.</p>
          </Fn>
          <Fn sig="function transferOwnership(address to)" who="Bound action, while Executing">
            <p>Moves the order&apos;s Actions token to <C>to</C> without approval. The order stays Live.</p>
          </Fn>
        </>
      ),
    },
    {
      id: "events",
      title: "Events",
      body: (
        <Code>{`event Activated(address indexed owner, bytes activationTerms);
event Executed(address indexed actor, uint256 suppliedValue, bool complete);
event Canceled(address indexed owner);
event Expired();
event Released(address indexed actor, address indexed recipient);
event Credited(address indexed beneficiary, uint256 amount);
event CreditWithdrawn(address indexed beneficiary, address indexed recipient, uint256 amount);
event SurplusWithdrawn(address indexed recipient, uint256 amount);`}</Code>
      ),
    },
    {
      id: "receiving",
      title: "Receiving",
      body: (
        <p>
          <C>receive()</C> accepts ETH at any time and emits nothing. <C>onERC721Received</C> accepts any ERC-721.
        </p>
      ),
    },
  ],
};

export const actionsToken: Doc = {
  slug: "reference/actions",
  group: G,
  title: "Actions",
  lead: "ERC-721 “Market Actions” (ACTION). One token per order; token id = order address.",
  sections: [
    {
      id: "ownership",
      title: "Ownership rules",
      body: (
        <ul>
          <li>Minted once, at activation. A mint to the issuer writes only the balance; the owner is derived until the first transfer.</li>
          <li>Transfers need the order to be live (Live, Idle, before deadline) or Completed, and never go to the order itself.</li>
          <li>Burned only by its own order, while Idle and Live, as it is canceled or expires.</li>
          <li>Kept after execution as a transferable record without authority.</li>
        </ul>
      ),
    },
    {
      id: "functions",
      title: "Functions",
      body: (
        <>
          <Fn sig="function orderOf(uint256 id) view returns (Order)" reverts={["NotOrder"]}>
            <p>The order for a token id, checked against Market.</p>
          </Fn>
          <Fn sig="function isLive(uint256 id) view returns (bool)">
            <p>The order&apos;s <C>isLive()</C>.</p>
          </Fn>
          <Fn sig="function royaltyInfo(uint256 id, uint256 price) view returns (address receiver, uint256 amount)">
            <p>
              ERC-2981. For a Live order, the action&apos;s <C>royaltyOf(order, price)</C> under a 100,000 gas limit,
              capped at the price. A revert, no answer or no receiver gives none; an executed record gives none.
            </p>
          </Fn>
          <Fn sig="function tokenURI(uint256 id) view returns (string memory)">
            <p>
              The metadata source&apos;s answer, or <C>defaultURI(id)</C> if the source is unset, reverts, answers empty
              or leaves less than 500,000 gas for the fallback.
            </p>
          </Fn>
          <Fn sig="function defaultURI(uint256 id) view returns (string memory)">
            <p>
              Base64 JSON from the order alone: name, issuer, action, action code hash, config hash, activation terms
              hash, deadline and status (<C>live</C>, <C>busy</C>, <C>expired</C>, <C>executed</C>). Calls no action.
            </p>
          </Fn>
          <Fn sig="function refreshMetadata()" who="Anyone">
            <p>Emits <C>BatchMetadataUpdate(0, type(uint256).max)</C>.</p>
          </Fn>
          <Fn sig="function market() view returns (address); function metadata() view returns (IActionsMetadata)">
            <p>The Market and the immutable metadata source.</p>
          </Fn>
        </>
      ),
    },
    {
      id: "order-only",
      title: "Called by orders only",
      body: (
        <Table
          head={["Function", "Caller and phase"]}
          rows={[
            [<C key="1">mint(to, id)</C>, "The order, while Activating"],
            [<C key="2">move(id, to)</C>, "The order, while Executing (transferOwnership)"],
            [<C key="3">executed(id)</C>, "The order, while Executing, as it completes. Emits MetadataUpdate."],
            [<C key="4">burn(id)</C>, "The order, while Idle and Live (cancel, expiry)"],
          ]}
        />
      ),
    },
    {
      id: "interfaces",
      title: "Interfaces",
      body: (
        <p>
          ERC-721, ERC-2981 (<C>0x2a55205a</C>) and ERC-4906 (<C>0x49064906</C>) via <C>supportsInterface</C>. Events:
          the ERC-721 set, <C>MetadataUpdate(uint256)</C>, <C>BatchMetadataUpdate(uint256, uint256)</C>.
        </p>
      ),
    },
  ],
};

export const exchange: Doc = {
  slug: "reference/exchange-action",
  group: G,
  title: "ExchangeAction",
  lead: "NFT sales and bids for ETH, with price schedules, ERC-2981 royalties and a snapshotted fee. One shared contract.",
  sections: [
    {
      id: "types",
      title: "Types",
      body: (
        <Code>{`enum Side { Sale, Bid }
enum SaleMode { BuyAndClaim, Buy, Claim }

struct Schedule { uint256 startPrice; uint256 endPrice; uint64 startTime; uint64 endTime; }

struct SaleConfig {
    Side side;            // Sale
    IERC721 nft;
    uint256 tokenId;
    Schedule schedule;    // initial asking price, bound to the owner named at creation
    uint16 maxFeeBps;     // activation reverts if FeeConfig's rate is higher
    uint16 maxRoyaltyBps; // initial price's royalty limit
}

struct BidConfig {
    Side side;            // Bid
    IERC721 nft;
    bool anyToken;        // collection-wide; tokenId must be 0
    uint256 tokenId;
    Schedule schedule;
    uint16 maxFeeBps;
    uint64 maxExecutions; // > 0; completes after the last
    uint64 minActionTimeLeft; // only when nft is Actions
}

struct Quote { uint256 price; uint256 fee; address feeTo; uint256 royalty; address royaltyTo; uint256 proceeds; }`}</Code>
      ),
    },
    {
      id: "sale",
      title: "Sales",
      body: (
        <>
          <p>
            Activation escrows the NFT from the issuer (approve ExchangeAction). The order&apos;s Actions token is what
            is for sale. Input: <C>abi.encode(SaleMode mode, address recipient, uint256 maxPrice, uint64 minActionTimeLeft)</C>.
          </p>
          <Table
            head={["Mode", "Who", "Effect"]}
            rows={[
              ["BuyAndClaim", "Anyone but the owner", "Pays the asking price. NFT and Actions token go to recipient. Completes."],
              ["Buy", "Anyone but the owner", "Pays the asking price. Actions token goes to recipient; the order stays Live with the NFT."],
              ["Claim", "Owner, no ETH", "NFT goes to recipient. Completes; the owner keeps the Actions token as a record."],
            ]}
          />
          <p>
            Overpayment returns to the executing account. Proceeds go to the owner at the moment of sale.{" "}
            <C>Buy</C> of another order&apos;s Actions token reverts <C>ClaimRequired</C>.
          </p>
        </>
      ),
    },
    {
      id: "asks",
      title: "Asking prices",
      body: (
        <>
          <Fn sig="function setAsk(Order order, Schedule calldata schedule, uint64 expiry, uint16 maxRoyaltyBps)" who="Owner of a live sale order's Actions token" reverts={["NotAuthorized", "NotSale", "ActionNotLive", "NotOwner", "InvalidConfig"]}>
            <p>Sets the caller&apos;s asking price. <C>expiry</C> 0 means until the order&apos;s deadline.</p>
          </Fn>
          <Fn sig="function cancelAsk(Order order)" who="Owner">
            <p>Takes the order off sale without ending it.</p>
          </Fn>
          <Fn sig="function askOf(Order order) view returns (Schedule schedule, address seller, uint64 expiry, bool active, uint16 maxRoyaltyBps)">
            <p>
              The price that applies now. <C>active</C> only while <C>seller</C> owns the Actions token, the ask has not
              expired, and the order is live. Does not check the schedule&apos;s start.
            </p>
          </Fn>
        </>
      ),
    },
    {
      id: "bid",
      title: "Bids",
      body: (
        <p>
          Funded by ETH at creation and any later transfer. Input: <C>abi.encode(uint256 tokenId, uint256 minProceeds, address proceedsTo)</C>,
          no ETH. The executing account must hold the NFT and have approved ExchangeAction; the NFT goes to the bid
          order&apos;s owner. <C>executions(order)</C> counts fills. Collection-wide bids on Actions tokens are refused.
        </p>
      ),
    },
    {
      id: "money",
      title: "Price, fee and royalty",
      body: (
        <ul>
          <li>
            <C>priceAt(schedule, t)</C>: linear between the endpoints, held after; movement rounds down. Execution
            before <C>startTime</C> reverts <C>NotStarted</C>.
          </li>
          <li>
            Fee: the activation snapshot of <C>FeeConfig.feeBps()</C> (the order&apos;s activation terms), paid to{" "}
            <C>FeeConfig.recipient()</C> at execution.
          </li>
          <li>
            Royalty: <C>royaltyOf(nft, tokenId, price)</C>, capped at price − fee. For a live sale order&apos;s Actions
            token it descends to the NFT that order holds, at any depth. Reverts <C>BadRoyalty</C> for a nonzero royalty
            with no receiver or paid to a Market order.
          </li>
        </ul>
      ),
    },
    {
      id: "views",
      title: "Other views",
      body: (
        <Table
          head={["Function", "Returns"]}
          rows={[
            [<C key="1">quote(order, input)</C>, "Advisory Quote. Does not check custody, funding, approvals, executions or liveness."],
            [<C key="2">sideOf(order)</C>, "Sale or Bid."],
            [<C key="3">saleConfigOf(order) / bidConfigOf(order)</C>, "Decoded config."],
            [<C key="4">royaltyOf(order, price)</C>, "IActionRoyalty answer used by Actions.royaltyInfo."],
            [<C key="5">ownerExecutes(order)</C>, "false: anyone may execute (Claim is the owner's alone)."],
            [<C key="6">fees() / actions() / market()</C>, "Linked contracts."],
          ]}
        />
      ),
    },
    {
      id: "events-errors",
      title: "Events and errors",
      body: (
        <>
          <Code>{`event Exchanged(address indexed order, uint256 indexed tokenId, Side side, address actor,
    address nftRecipient, address proceedsTo, uint256 price, uint256 fee, uint256 royalty);
event AskSet(address indexed order, address indexed seller, Schedule schedule, uint64 expiry, uint16 maxRoyaltyBps);
event AskCanceled(address indexed order, address indexed seller);
event Claimed(address indexed order, address indexed owner, address recipient);`}</Code>
          <p>
            <C>nftRecipient</C> is zero for <C>Buy</C>. Errors: <C>InvalidConfig</C>, <C>FeeAboveMax</C>,{" "}
            <C>NotStarted</C>, <C>AboveMaxPrice</C>, <C>Underpaid</C>, <C>RoyaltyAboveLimit</C>, <C>BadRoyalty</C>,{" "}
            <C>WrongToken</C>, <C>BelowMinProceeds</C>, <C>InsufficientFunds</C>, <C>UnexpectedValue</C>,{" "}
            <C>ZeroAddress</C>, <C>NotHeld</C>, <C>NotDelivered</C>, <C>ActionNotLive</C>, <C>ActionTimeLeft</C>,{" "}
            <C>InvalidLifetime</C>, <C>NotForSale</C>, <C>OwnerBuys</C>, <C>NotSale</C>, <C>ClaimRequired</C>, and from
            ActionBase <C>NotAuthorized</C>, <C>NotOwner</C>, <C>NotEscrowed</C>, <C>NothingToRelease</C>.
          </p>
        </>
      ),
    },
    {
      id: "release",
      title: "Ending a sale",
      body: (
        <p>
          The owner claims, or cancels and then releases. If the order expires, its owner at that moment is the residual
          and alone may release the NFT. When the NFT is another order&apos;s Actions token and that order expired while
          held, release finalizes it if needed and releases its NFT to the recipient.
        </p>
      ),
    },
  ],
};

export const reserved: Doc = {
  slug: "reference/reserved-action",
  group: G,
  title: "ReservedAction",
  lead: "Sells one operation a target contract reserved for the order, such as a palette change on an artwork.",
  sections: [
    {
      id: "config",
      title: "Config",
      body: (
        <Code>{`struct Config {
    IReservedActionTarget target;
    bytes operation;     // what the target will perform
    uint256 price;       // exactly what the executor pays
    uint256 targetValue; // <= price; forwarded to the target
    bool ownerOnly;      // true: only the owner executes
}`}</Code>
      ),
    },
    {
      id: "flow",
      title: "Flow",
      body: (
        <ol>
          <li>
            The issuer authorizes ReservedAction on the target (for Artwork, an ERC-721 approval), then creates the order.
          </li>
          <li>
            Activation calls <C>target.reserve(issuer, order, operation, deadline, targetValue)</C>, checks the recorded
            reservation, and stores the target&apos;s code hash as activation terms.
          </li>
          <li>
            Execution takes exactly <C>price</C>, calls <C>performAction{"{"}value: targetValue{"}"}(operation, input)</C>{" "}
            from the order, requires <C>Consumed</C>, and credits <C>price − targetValue</C> to the issuer when{" "}
            <C>ownerOnly</C>, otherwise to the owner.
          </li>
          <li>After the order ends, anyone may release the reservation through <C>order.release(residual, &quot;&quot;)</C>.</li>
        </ol>
      ),
    },
    {
      id: "api",
      title: "Functions, events, errors",
      body: (
        <>
          <p>
            <C>configOf(order)</C>, <C>ownerExecutes(order)</C>. Event <C>ActionPerformed(order, actor, target, price)</C>.
            Errors: <C>InvalidConfig</C>, <C>ReservationMismatch</C>, <C>TargetChanged</C>, <C>WrongPayment</C>,{" "}
            <C>NotConsumed</C>. Execution input is passed to the target unchanged.
          </p>
          <Note kind="warn">
            <p>A target&apos;s <C>Consumed</C> is its own claim. See <A href="/docs/guides/targets">Reservation targets</A>.</p>
          </Note>
        </>
      ),
    },
  ],
};

export const periphery: Doc = {
  slug: "reference/periphery",
  group: G,
  title: "FeeConfig, FillVerifier, metadata",
  lead: "The small contracts around the core: the fee setting, an outcome checker, and the metadata source.",
  sections: [
    {
      id: "fee-config",
      title: "FeeConfig",
      body: (
        <>
          <p>
            Read by ExchangeAction. <C>feeBps()</C> (at most <C>MAX_FEE_BPS = 100</C>) applies to orders activated
            afterwards; <C>recipient()</C> receives every fee at execution, including for old orders.
          </p>
          <Table
            head={["Function", "Who"]}
            rows={[
              [<C key="1">setFee(uint16 bps)</C>, "admin"],
              [<C key="2">setRecipient(address)</C>, "admin"],
              [<C key="3">setAdmin(address) / acceptAdmin()</C>, "admin offers, new admin accepts"],
            ]}
          />
          <p>
            Events: <C>FeeSet</C>, <C>RecipientSet</C>, <C>AdminOffered</C>, <C>AdminSet</C>. A recipient that refuses ETH
            makes every fee-bearing execution revert until it is changed.
          </p>
        </>
      ),
    },
    {
      id: "fill-verifier",
      title: "FillVerifier",
      body: (
        <>
          <p>Stateless outcome checks for one transaction. No owner, custody or approvals; reads with staticcall.</p>
          <Code>{`function snapshot(address target, bytes calldata query) external;            // stores a uint256 answer
function requireIncrease(address target, bytes calldata query, uint256 minimum) external;
function requireEqual(address target, bytes calldata query, bytes calldata expected) external view;
function ethBalance(address account) external view returns (uint256);`}</Code>
          <p>
            Snapshots live in transient storage keyed by the caller and are used once. Errors: <C>QueryFailed</C>,{" "}
            <C>NoSnapshot</C>, <C>TooLittle</C>, <C>Mismatch</C>.
          </p>
        </>
      ),
    },
    {
      id: "metadata",
      title: "ActionsMetadata and ActionsRenderer",
      body: (
        <p>
          <C>ActionsMetadata</C> is the source Actions asks for <C>tokenURI</C>. Its two-step admin can replace the
          renderer with <C>setRenderer</C> until <C>freeze()</C>, which is permanent. <C>ActionsRenderer</C> renders the
          same JSON for every order: its name, the score of the order&apos;s address as the image, and issuer, action and
          status traits. Neither has any authority over orders or assets.
        </p>
      ),
    },
  ],
};

export const scores: Doc = {
  slug: "reference/scores",
  group: G,
  title: "Scores",
  lead: "ERC-721 “Scores” (SCORE): one artwork per address, drawn on chain by ScoreRenderer. Token id = uint160(subject).",
  sections: [
    {
      id: "claims",
      title: "Claiming",
      body: (
        <>
          <Fn sig="function claim(address to)" reverts={["ActionSubject", "ZeroSubject"]}>
            <p>Mints the caller&apos;s own score to <C>to</C>. Orders cannot use this path.</p>
          </Fn>
          <Fn sig="function claimWithSignature(address subject, address recipient, uint256 nonce, uint256 deadline, bytes calldata signature)" who="Anyone, with the subject's signature">
            <p>
              EIP-712 <C>Claim(address subject,address recipient,uint256 nonce,uint256 deadline)</C>. ECDSA or ERC-1271.
            </p>
          </Fn>
          <Fn sig="function claimExecutedAction(address order, address to)" who="The executed order's beneficiary" reverts={["NotAction", "NotExecuted", "NotEntitled"]}>
            <p>Mints a Completed order&apos;s archive score. The beneficiary is the order&apos;s residual.</p>
          </Fn>
          <Fn sig="function claimExecutedActionWithSignature(address order, address recipient, uint256 nonce, uint256 deadline, bytes calldata signature)" who="Anyone, with the beneficiary's signature">
            <p>
              EIP-712 <C>ArchiveClaim(address action,address beneficiary,address recipient,uint256 nonce,uint256 deadline)</C>.
            </p>
          </Fn>
        </>
      ),
    },
    {
      id: "nonces",
      title: "Nonces and domain",
      body: (
        <p>
          Domain: name <C>Scores</C>, version <C>1</C>, chain id, the Scores address. <C>nonces(signer, purpose)</C> with
          purpose <C>WALLET = 0</C> or <C>ARCHIVE = 1</C> advances on a successful signed mint or{" "}
          <C>cancelNonce(purpose)</C>, which revokes every outstanding signature for that purpose.
        </p>
      ),
    },
    {
      id: "views",
      title: "Views",
      body: (
        <p>
          <C>svg(subject)</C> draws any address, minted or not. <C>archiveClaimant(order)</C> returns who may claim an
          executed order&apos;s score now. <C>tokenURI</C> carries subject, renderer, origin and, for archives,
          beneficiary traits. An archive marks a completed order, not a trade.
        </p>
      ),
    },
  ],
};

export const deployments: Doc = {
  slug: "deployments",
  group: "Resources",
  title: "Deployments",
  lead: "Where the contracts live, and how to check you are talking to the right code.",
  sections: [],
};

export const security: Doc = {
  slug: "security",
  group: "Resources",
  title: "Trust model",
  lead: "What each party can and cannot do. Read this before you put assets behind an integration.",
  sections: [
    {
      id: "parties",
      title: "Parties",
      body: (
        <Table
          head={["Party", "Can", "Cannot"]}
          rows={[
            ["Core (Market, Order, Actions)", "Run the lifecycle", "Be upgraded, paused or administered"],
            ["Action implementation", "Move what its orders hold, as its code says", "Act for orders bound to other actions"],
            ["Owner of an Actions token", "Cancel, set prices, claim, receive proceeds", "Call arbitrary code as the order"],
            ["FeeConfig admin", "Set the rate (≤ 1%) for new orders, change the recipient", "Touch order funds; change an order's snapshotted rate"],
            ["ActionsMetadata admin", "Change or freeze the artwork of every Actions token", "Affect orders or assets"],
            ["Collections and royalty receivers", "Revert, reenter or lie; block their own sales", "Redirect payments past the order's checks"],
            ["Reservation targets", "Report Consumed without doing the work", "Spend more than targetValue"],
          ]}
        />
      ),
    },
    {
      id: "integrators",
      title: "Rules for integrators",
      body: (
        <ul>
          <li>Authenticate orders with isOrder and the action code hash; never trust an index.</li>
          <li>Approve actions, never orders. Prefer single-token approvals.</li>
          <li>Approving an operator for Actions tokens hands over the orders they own.</li>
          <li>Read state at one block before showing or filling; events lag reality.</li>
          <li>Recipient contracts must be able to move ERC-721s without onERC721Received.</li>
          <li>Never describe the contracts as audited or safe; they are experimental.</li>
        </ul>
      ),
    },
  ],
};
