import { A, C, Code, Note, Table, type Doc } from "../ui";

export const overview: Doc = {
  slug: "",
  group: "Getting started",
  title: "Market contracts",
  lead: (
    <>
      Market is a permissionless Ethereum protocol in which every order is an order for an authorized contract action:
      a sale, a bid, or a reserved change to an artwork. Every order is its own small account, owned through an ERC-721
      token, and run by a shared action contract. These docs are for developers building clients and contracts on top
      of it.
    </>
  ),
  sections: [
    {
      id: "shape",
      title: "The shape of the system",
      body: (
        <>
          <h3>Core primitives</h3>
          <p>
            Three contracts and one interface. They have no owner, fee, allowlist, pause or upgrade path, and know
            nothing about NFTs, prices or royalties.
          </p>
          <Table
            head={["Primitive", "Role"]}
            rows={[
              [<C key="m">Market</C>, "Factory and registry. Creates and activates every order; isOrder(address) is the only registry."],
              [<C key="o">Order</C>, "One minimal-proxy clone per order. Holds the order's assets and runs its lifecycle."],
              [<C key="a">Actions</C>, "ERC-721. One token per order, token id = order address. Whoever owns it owns the order."],
              [<C key="i">IAction</C>, "The interface every action implements. An order is bound to one action and its code hash for life."],
            ]}
          />
          <h3>Actions</h3>
          <p>
            Everything application-specific (who may execute, prices, fees, royalties, delivery) lives in an action.
            Two shared actions are deployed; anyone can deploy their own and create orders bound to it. See{" "}
            <A href="/docs/guides/actions">Writing an action</A> and <A href="/docs/guides/targets">Reservation targets</A>.
          </p>
          <Table
            head={["Action", "Role"]}
            rows={[
              [<C key="e">ExchangeAction</C>, "NFT sales and bids, paid in ETH, with royalties and a fee of at most 1%."],
              [<C key="r">ReservedAction</C>, "Performs one operation a target contract reserved for the order."],
              ["Your own action", "Any contract implementing IAction."],
              ["Your own target", "A contract that reserves operations for ReservedAction orders, such as an artwork's settings."],
            ]}
          />
          <h3>Supporting contracts</h3>
          <p>
            Configuration read by an action, helpers for clients, and optional extras. None has authority over orders
            or assets, and the core never calls any of them except Actions reading metadata.
          </p>
          <Table
            head={["Contract", "Role"]}
            rows={[
              [<C key="f">FeeConfig</C>, "Fee rate and recipient read by ExchangeAction. Capped at 100 bps."],
              [<C key="v">FillVerifier</C>, "Stateless helper for checking an execution's outcome in the same transaction."],
              [<C key="md">ActionsMetadata</C>, "Metadata source for Actions tokens, with a replaceable, freezable renderer."],
              [<C key="s">Scores</C>, "Optional ERC-721 of address artwork; executed orders can mint an archive."],
            ]}
          />
        </>
      ),
    },
    {
      id: "lifecycle",
      title: "One order, end to end",
      body: (
        <>
          <ol>
            <li>
              <strong>Create.</strong> <C>Market.create(spec, owner)</C> deploys an Order clone with the issuer, the
              action, the action's code hash, the deadline and the config written into its code, then activates it in
              the same call. The action brings the backing in: a sale escrows the issuer&apos;s NFT, a bid holds the ETH
              sent along.
            </li>
            <li>
              <strong>Own.</strong> The order&apos;s Actions token goes to <C>owner</C> (the issuer by default). Moving
              the token moves control of the order.
            </li>
            <li>
              <strong>Execute.</strong> <C>order.execute(input)</C> runs the action. The action decides who may execute
              and what happens.
            </li>
            <li>
              <strong>End.</strong> The order completes, is canceled by its owner, or expires. The owner at that moment
              becomes the residual and cleans up with <C>release</C> and <C>withdrawSurplus</C>.
            </li>
          </ol>
          <p>
            Read <A href="/docs/concepts">Core concepts</A> next, or jump to the <A href="/docs/quickstart">Quickstart</A>.
          </p>
        </>
      ),
    },
    {
      id: "conventions",
      title: "Conventions in these docs",
      body: (
        <Table
          head={["Term", "Meaning"]}
          rows={[
            ["Actions token", "The ERC-721 on the Actions contract that owns an order. Always named this way, never just “token”."],
            ["NFT", "Any other ERC-721, such as the one a sale order holds."],
            ["Issuer", "The account that called Market.create."],
            ["Owner", "The current holder of the order's Actions token."],
            ["Residual", "The owner at the moment the order ended. Controls cleanup."],
            ["Deadline", "Exclusive Unix time. At or after it the order cannot execute. Zero never expires."],
          ]}
        />
      ),
    },
  ],
};

export const concepts: Doc = {
  slug: "concepts",
  group: "Getting started",
  title: "Core concepts",
  lead: "Orders, Actions tokens, states and phases, residuals and credits: the rules every action and client builds on.",
  sections: [
    {
      id: "orders",
      title: "Orders are accounts",
      body: (
        <>
          <p>
            Each order is an ERC-1167 clone of one fixed <C>Order</C> implementation, created with plain{" "}
            <C>CREATE</C>. Its commitments are appended to its own code, so they can never change:
          </p>
          <Code>{`order.issuer()          // who created it
order.action()          // the action implementation
order.actionCodehash()  // runtime code hash of the action at creation
order.deadline()        // exclusive; 0 = never
order.config()          // opaque bytes only the action reads
order.tokenId()         // uint256(uint160(address(order)))`}</Code>
          <p>
            Addresses are not predictable from the spec: there is no salt. A contract that creates an order gets the
            address from the return value of <C>create</C> and can act on it in the same transaction.
          </p>
          <Note>
            <p>
              <C>actionCodehash</C> pins runtime bytecode only. It does not freeze a proxy&apos;s target, mutable storage
              or other contracts the action depends on.
            </p>
          </Note>
        </>
      ),
    },
    {
      id: "actions-token",
      title: "Ownership through the Actions token",
      body: (
        <>
          <p>
            Every order has exactly one Actions token, minted at activation. The token id is the order address. The
            owner of that token:
          </p>
          <ul>
            <li>can cancel the live order;</li>
            <li>receives what the action pays or delivers to the owner (a sale&apos;s proceeds, a bid&apos;s NFTs);</li>
            <li>sets the asking price of a sale order and may claim its NFT.</li>
          </ul>
          <p>
            Actions tokens move like any ERC-721 while the order is live (Live, Idle and before its deadline) or once it
            has executed. When an order executes, its Actions token stays with its owner as a record that carries no
            authority. Cancel and expiry burn it.
          </p>
        </>
      ),
    },
    {
      id: "states",
      title: "States and phases",
      body: (
        <>
          <Table
            head={["state()", "Meaning"]}
            rows={[
              ["None (0)", "Only inside create, before activation."],
              ["Live (1)", "Active. May execute, be canceled, or expire."],
              ["Completed (2)", "Executed to completion. Terminal."],
              ["Canceled (3)", "Ended early by its owner. Terminal."],
              ["Expired (4)", "Ended at its deadline by finalizeExpiry(). Terminal."],
            ]}
          />
          <p>
            <C>phase()</C> is transient: Idle, Activating, Executing, Releasing or Withdrawing. Every state-changing
            entry point requires Idle, so one order never runs two operations at once. Different orders stay composable
            within one transaction.
          </p>
          <p>
            <C>isLive()</C> is the check clients want: Live, Idle and before the deadline. An order past its deadline
            stays Live until anyone calls <C>finalizeExpiry()</C>.
          </p>
        </>
      ),
    },
    {
      id: "residual",
      title: "Residual, release and surplus",
      body: (
        <>
          <p>
            When an order ends, the current owner becomes its <strong>residual</strong> (<C>residual()</C>). From then on
            only the residual controls cleanup:
          </p>
          <ul>
            <li>
              <C>release(recipient, input)</C> asks the action to return backing (for a sale, the NFT still inside).
              Anyone may call it with the residual as recipient; only the residual may name another recipient.
            </li>
            <li>
              <C>withdrawSurplus(recipient, amount)</C> sends free ETH (for a bid, the unspent budget).
            </li>
          </ul>
          <p>Cleanup is separate from termination and can be retried.</p>
        </>
      ),
    },
    {
      id: "credits",
      title: "Credits",
      body: (
        <p>
          An action can reserve ETH inside an order for a beneficiary with <C>credit</C>, for example the issuer&apos;s
          share of a reserved action. <C>freeBalance()</C> is the balance minus all credits. Credits survive every
          terminal state. The beneficiary sends its credit anywhere with <C>withdrawCredit(recipient)</C>; anyone can
          pay a beneficiary its own credit with <C>releaseCredit(beneficiary)</C>.
        </p>
      ),
    },
    {
      id: "who-decides",
      title: "Who promises what",
      body: (
        <Table
          head={["Promise", "Comes from"]}
          rows={[
            ["Commitments are fixed and readable; lifecycle, deadline, phase guard, credit accounting, Actions token rules", "Core: Market, Order, Actions"],
            ["Who may execute, prices, fees, royalties, custody checks, delivery, what release returns", "The action implementation"],
            ["A reserved operation stays available until used, released or expired", "The reservation target"],
          ]}
        />
      ),
    },
  ],
};

export const quickstart: Doc = {
  slug: "quickstart",
  group: "Getting started",
  title: "Quickstart",
  lead: "List an NFT, buy it, and make an offer with viem. Each step is one contract call.",
  sections: [
    {
      id: "setup",
      title: "Setup",
      body: (
        <>
          <p>
            You need the Market and ExchangeAction addresses from <A href="/docs/deployments">Deployments</A>, and their
            ABIs (compile the contracts or copy them from a verified explorer page). The snippets use{" "}
            <A href="https://viem.sh">viem</A>.
          </p>
          <Code lang="ts">{`import { encodeAbiParameters, parseEther, zeroAddress } from "viem";

const schedule = { type: "tuple", components: [
  { name: "startPrice", type: "uint256" }, { name: "endPrice", type: "uint256" },
  { name: "startTime", type: "uint64" },  { name: "endTime", type: "uint64" },
] } as const;

const saleConfig = [{ type: "tuple", components: [
  { name: "side", type: "uint8" }, { name: "nft", type: "address" }, { name: "tokenId", type: "uint256" },
  { ...schedule, name: "schedule" }, { name: "maxFeeBps", type: "uint16" }, { name: "maxRoyaltyBps", type: "uint16" },
] }] as const;`}</Code>
        </>
      ),
    },
    {
      id: "list",
      title: "1. List an NFT",
      body: (
        <>
          <p>
            Approve <strong>ExchangeAction</strong> (never an order) for the NFT, then create a sale order. Activation
            moves the NFT into the new order.
          </p>
          <Code lang="ts">{`await wallet.writeContract({ address: nft, abi: erc721Abi, functionName: "approve", args: [EXCHANGE, tokenId] });

const price = parseEther("1");
const config = encodeAbiParameters(saleConfig, [{
  side: 0, nft, tokenId,
  schedule: { startPrice: price, endPrice: price, startTime: 0n, endTime: 0n }, // fixed price
  maxFeeBps: 100,      // refuse a fee above 1%
  maxRoyaltyBps: 1000, // refuse a royalty above 10%
}]);

const { result: order } = await publicClient.simulateContract({
  account, address: MARKET, abi: marketAbi, functionName: "create",
  args: [{ action: EXCHANGE, deadline: 0n, config }, zeroAddress], // owner 0 = you
});
await wallet.writeContract({ address: MARKET, abi: marketAbi, functionName: "create",
  args: [{ action: EXCHANGE, deadline: 0n, config }, zeroAddress] });`}</Code>
          <Note>
            <p>
              The order address comes from <C>create</C>&apos;s return value, or from the <C>Created</C> event in the
              receipt. It cannot be computed in advance.
            </p>
          </Note>
        </>
      ),
    },
    {
      id: "buy",
      title: "2. Buy it",
      body: (
        <>
          <p>
            Read the asking price, then execute with <C>BuyAndClaim</C>. The buyer receives the NFT and the order&apos;s
            Actions token as a record. ETH above the price is refunded in the same call.
          </p>
          <Code lang="ts">{`const [, , , active] = await publicClient.readContract({
  address: EXCHANGE, abi: exchangeAbi, functionName: "askOf", args: [order] });
const quote = await publicClient.readContract({
  address: EXCHANGE, abi: exchangeAbi, functionName: "quote", args: [order, "0x"] }); // advisory

const input = encodeAbiParameters(
  [{ type: "uint8" }, { type: "address" }, { type: "uint256" }, { type: "uint64" }],
  [0 /* BuyAndClaim */, buyer, quote.price /* maxPrice */, 0n],
);
await wallet.writeContract({ address: order, abi: orderAbi, functionName: "execute",
  args: [input], value: quote.price });`}</Code>
        </>
      ),
    },
    {
      id: "offer",
      title: "3. Make an offer",
      body: (
        <>
          <p>
            A bid order holds ETH. Send the budget with <C>create</C>. Any holder of a matching NFT can accept; the NFT
            goes to the owner of the bid order&apos;s Actions token.
          </p>
          <Code lang="ts">{`const bidConfig = [{ type: "tuple", components: [
  { name: "side", type: "uint8" }, { name: "nft", type: "address" }, { name: "anyToken", type: "bool" },
  { name: "tokenId", type: "uint256" }, { ...schedule, name: "schedule" }, { name: "maxFeeBps", type: "uint16" },
  { name: "maxExecutions", type: "uint64" }, { name: "minActionTimeLeft", type: "uint64" },
] }] as const;

const each = parseEther("0.5");
const config = encodeAbiParameters(bidConfig, [{
  side: 1, nft, anyToken: true, tokenId: 0n,
  schedule: { startPrice: each, endPrice: each, startTime: 0n, endTime: 0n },
  maxFeeBps: 100, maxExecutions: 3n, minActionTimeLeft: 0n,
}]);
await wallet.writeContract({ address: MARKET, abi: marketAbi, functionName: "create",
  args: [{ action: EXCHANGE, deadline, config }, zeroAddress], value: each * 3n });

// A seller accepts: approve ExchangeAction for the NFT, then
const input = encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "address" }],
  [tokenId, minProceeds, seller]);
await sellerWallet.writeContract({ address: bidOrder, abi: orderAbi, functionName: "execute", args: [input] });`}</Code>
        </>
      ),
    },
    {
      id: "next",
      title: "Where next",
      body: (
        <ul>
          <li>
            <A href="/docs/guides/clients">Building a client</A>: every flow, the checks to run before showing an order.
          </li>
          <li>
            <A href="/docs/guides/composing">Composing contracts</A>: buying, holding and reselling orders from a contract.
          </li>
          <li>
            <A href="/docs/reference/exchange-action">ExchangeAction reference</A>: every mode, field and error.
          </li>
        </ul>
      ),
    },
  ],
};
