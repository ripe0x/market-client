# Market V1 client

The V1 marketplace supports Ethereum 1.1.0 and Sepolia 1.1.0 at `9ede5eb550958d634b819b0837cc2632771a8c49`, and [Market 1.0 on Sepolia](#market-10). Sepolia 1.0.0 is no longer supported. An Action has its own address. Its numeric address is the ERC1155 ID. The V1 marketplace trades units of that ID. The signed routes and the separate read-only inspector at `/native-preview` share one planner.

## Ethereum 1.1.0

The [Ethereum release file](apps/web/data/mainnet.json) comes from seven finalized deployment receipts. Market starts at block 26,747,430. The three-payment-call canary finalized through block 26,750,628. Never populate the client from predictions or publish a rehearsal file.

With Web3.py 7 installed, run the read-only verifier from the client root. It reads Ethereum through `https://mainnet.gateway.tenderly.co`.

```sh
R="$MARKET_REPO/broadcast/market-1.1.0/mainnet-4db0738-ea194-4329"
python3 -EPB scripts/verify-mainnet.py "$R/unsigned-plan.json" "$R/mainnet"
```

At the end of deployment, the NFT fee must be 1%. The deployer `0xCB43078C32423F5348Cab5885911C3B5faE217F9` must hold Rate and `0xea194A186EBe76A84E2B2027f5f23F81939c05AD` must hold Income. The verifier checks both the initial addresses in FeePolicy and the actual unit balances at that block. Both rights can transfer later.

Review the output before placing it in `apps/web/data/mainnet.json`. Verify `rehearsal` is false. A different starting nonce, fee or holder requires a fresh deployment plan, review and matching plan digest in the verifier. Check canonical transaction inputs, all ten runtime hashes and the actual Market creation block. Track the reviewed JSON with the release. Both applications read this file.

- Netlify project `ripe-market-v1` reads listings, positions, activity and receipts from [Market mainnet](https://market-indexer-mainnet.fly.dev/v1). Older tabs can use `/api/mainnet/v1` on the app, which forwards to the same service. The app serves other public details through bounded `/api/mainnet/read` queries. A warm instance shares concurrent requests and caches successful responses for 5 seconds, artwork for 45 seconds and immutable source metadata for 120 seconds. A confirmed change may briefly display its previous state. Transaction preparation reads fresh state and simulates directly.
- The Fly app uses [one machine](apps/indexer/fly.mainnet.toml) in Ashburn and the `mainnet` target of `Dockerfile.indexer`. Its non-admin login owns its schemas in a dedicated database `market_indexer_mainnet` on the existing `market-indexer-sepolia-db` server. Fly holds the direct connection string. The login needs CREATE on this database to initialize the Ponder cache and `market_eth_26747430` schemas. The databases share availability, disk and administrators.
- For local operation set `MAINNET_INDEXER_URL=https://market-indexer-mainnet.fly.dev` and run `node scripts/mainnet.mjs pnpm --filter @market/indexer start:v1` with a separate local Postgres database. The web app uses the same manifest. Check [readiness](https://market-indexer-mainnet.fly.dev/ready) and require an advancing `/v1?limit=1` head before switching traffic. Ponder signals readiness when backfill finishes, shortly before its first live head. [Alerts](apps/indexer/ALERTS.md) cover database space, memory and a stalled index. A single instance has downtime on restart.
- Before activating the site, compare the indexed chain, Market address, first block, role issuances, payment events and current tip with the finalized deployment and canary. Verify the withdrawal amount and recipient from the transaction receipt.
- The local production build is `MAINNET_INDEXER_URL=https://market-indexer-mainnet.fly.dev node scripts/mainnet.mjs pnpm --filter @market/web build --webpack`. The Ethereum site enables the app only in the production build context. Branch previews default to docs. Check `/docs/mainnet-1.1.0.json`, the two role pages, name search, accounts, receipts and wallet network switching before public launch. Keep Sepolia on its own site. Versioned and unversioned Ethereum detail links must never resolve against Sepolia.

### Private checks

In a clean scratch export, pass `--fork-port` to the verifier with the matching local journal. Only that export receives the rehearsal file. Use `CANDIDATE_RUN=1`, `MARKET_MAINNET_FORK_RPC`, `MAINNET_INDEXER_URL` and `WEB_ORIGIN` on separate HTTP loopback ports at 127.0.0.1. Use fresh local PGlite storage with no production database. Run the same launchers. Wallet connectors and submission are disabled and the public Ethereum JSON returns 404. Never expose the private servers.

## Named Actions on a new Market

Sepolia 1.1.0 supports named issuance. On a verified Market exposing `actionTextLimits() = (96, 512)`, **Create** accepts an optional name and description. Those limits count UTF-8 bytes. The issuer fixes the text at creation for every unit and resale. The text alone proves nothing about the target or the rights it grants.

### Who listed the units?

Create only offers an initial listing for the connected wallet. Other clients can call `createAndAsk` or `createNamedAndAsk` to issue new units to someone else and set the first ask without that holder’s approval. This gives the issuer no authority over the holder’s existing assets. The holder can cancel or replace the ask, transfer the units or use them under the Action’s terms. A sale can happen before they act.

Display the issuer and the selling holder separately. Neither an `AskSet` seller nor a sale proves that the holder endorsed the text or set the price. On resale the holder may have changed.

For an NFT listing through `NFTListings`, the helper is the issuer. It checks that the caller owns the NFT and moves it directly into the Action with approval. The caller gets the unit. Canceling removes the ask. To recover the NFT, the holder must exercise the unit.

For the SDK, add `text: { name: "Paint the field", description: "Choose the final color." }` to the `create` or `createAndAsk` operation. Leave out `text` for an unnamed Action. Use an empty description for a name alone. Review the actual target, arguments, payment and expiry separately.

Ponder joins `ActionNamed` to `Created` by Action ID within one deployment. Choose a fresh schema for a new Market and index from its creation block. Keep the web and indexer deployment identities in sync. Browse uses the indexed text. The Action and receipt pages read `actionText()` from the source Action. The receipt records a completed call and grants no right to repeat it.

The local Print Studio and two-wallet ColorField browser test below require a Market built from the same named Action sources. Compile the ABI checks against those artifacts too. A manifest from the original V1 deployment cannot enable these features.

## Sepolia

### Market 1.0

The [1.0 manifest](apps/web/public/docs/sepolia-1.0.json) pins Market `0x52aafE2FdF1212F3EEa117595D06448ECcdbf53F` on chain 11155111 from block 12,457,583, built from contracts at `8d1754c4e37c8b95b4efff033159e70daf86ac84`. The app buys with `purchase`, which tries to send the seller's whole balance to their wallet in the buyer's transaction. Market 1.0 is the newer release. It is not the retired 1.0.0.

With Web3.py 7 installed, the read-only verifier rebuilds the manifest from the protocol's deployment journal once the receipts are finalized. It refuses a fork journal, a changed plan or a runtime that differs.

```sh
R="$MARKET_REPO/broadcast/market-1.0/sepolia"
python3 -EPB scripts/verify-market-1.py sepolia "$R/unsigned-plan.json" "$R"
```

`scripts/market-1.mjs sepolia` configures one build for Market 1.0 only and fails without that manifest. It serves no 1.1.0 route. The footer links a Market 1.1.0 build at its own address, where 1.1.0 balances, receipts and listings stay reachable.

```sh
node scripts/market-1.mjs sepolia pnpm --filter @market/web build --webpack
```

[sepolia.market.ripe.wtf](https://sepolia.market.ripe.wtf) is this build on Netlify project `ripe-market-sepolia`, deployed from a clean clone with `netlify deploy --filter @market/web --prod`. Its index is the same-origin `/api/sepolia` replay of the two contracts' logs from the Market's first block. A cold start scans 1,200 blocks per request with a quarter second between requests, because the public gateway throttles a burst and the fallback node has pruned older logs. The scan grows by about six requests, or two seconds, for each day of history. Move to a persistent index before a cold start outlasts the function time limit, which is days to weeks away.

The private browser check forks the live deployment and runs the same build against the fork.

```sh
anvil --host 127.0.0.1 --port 18773 --chain-id 11155111 --hardfork amsterdam --fork-url https://sepolia.gateway.tenderly.co --allow-origin http://127.0.0.1:3181 --mnemonic-random --silent
NEXT_DIST_DIR=.next-10fork node scripts/market-1.mjs sepolia env NEXT_PUBLIC_RPC_URL=http://127.0.0.1:18773 RPC_URL=http://127.0.0.1:18773 pnpm --filter @market/web build --webpack
NEXT_DIST_DIR=.next-10fork node scripts/market-1.mjs sepolia env NEXT_PUBLIC_RPC_URL=http://127.0.0.1:18773 RPC_URL=http://127.0.0.1:18773 pnpm --filter @market/web exec next start --hostname 127.0.0.1 --port 3181
SEPOLIA_10_UI=1 SEPOLIA_FORK_RPC=http://127.0.0.1:18773 E2E_BASE_URL=http://127.0.0.1:3181 pnpm --filter @market/web exec playwright test e2e/v1-market.spec.ts --workers=1 --grep 'Market 1.0 fork'
```

### Market 1.1.0

The [1.1.0 manifest](apps/web/public/docs/sepolia-1.1.0.json) pins Market `0xd54D320866F2127f2b59057f7Db09674fe3B5C46` on chain 11155111 from block 12,438,600. Run these commands from the client root in separate shells with `DATABASE_URL` unset. Keep PGlite data separate from previous deployments and forks.

```sh
DATABASE_SCHEMA=market_sep_12438600 node scripts/sepolia.mjs pnpm --filter @market/indexer start:v1 --hostname 127.0.0.1 --port 42268
SEPOLIA_INDEXER_URL=http://127.0.0.1:42268 node scripts/sepolia.mjs pnpm --filter @market/web exec next dev --hostname 127.0.0.1 --port 3168
SEPOLIA_110_READ=1 E2E_BASE_URL=http://127.0.0.1:3168 pnpm --filter @market/web exec playwright test e2e/sepolia-110.spec.ts
```

The root opens 1.1.0. New links include the deployment version. Original bare Action, receipt, collection and account links still resolve on 1.0.0. Receipt IDs start at 2^160 on both deployments. Share the full URL. Each Market keeps its own orders, credits and receipts. The launcher runs 1.1.0 only. No index serves 1.0.0, so its browse pages don’t work.

The Netlify site `ripe-market-sepolia` builds with `MARKET_SEPOLIA_VERSION=1.1.0 SEPOLIA_INDEXER_URL=/api/sepolia`. The read-only Next routes replay the two contracts’ logs, verify supply, credit and bid totals against Sepolia, and share a short-lived snapshot. This suits a small test deployment. New instances read from the creation block, so cold starts grow with chain history. For a persistent index, use the independent 1.1.0 Ponder schema `market_sep_12438600` and set its URL in `SEPOLIA_INDEXER_URL`.

**Yours** reads available credit onchain. Its offer and holding totals span all indexed pages. Compare the blocks before relying on a recent change. Cancel an expired or spent offer to release its escrow into credit. Canceling a listing leaves the NFT in custody. Choose **Take delivery** to retrieve it.

**Send credit to this wallet** calls `withdrawFor(account)`. You pay gas and the account receives its entire available balance at execution. Only the credited account can redirect a payment or choose a partial amount. Anyone can trigger a full payout before you withdraw. Check **Last payout** if credit has already moved.

Payments excludes Actions registered with its own Market. To fund a voucher, deposit credit for that Action in its own Payments contract. Sending ETH directly to the Action can leave it available to its fixed surplus recipient. An Action on the other deployment has no special protection here. A consumable withdrawal can use a unit even for zero ETH if the terms allow it.

The **Income** holder controls accrued and future fees. The **Rate** holder controls the percentage for new NFT delivery Actions, from 0% through 1% in steps of 0.01%. Selling or transferring the unit passes that authority to the new holder. Existing NFT Actions keep their original fee.

### Private 1.1.0 browser verification

Use a fresh disposable fork and its own PGlite directory. The tests transfer fee roles temporarily on Anvil, change and restore the rate, exercise Income, advance fork time through expiry, redeem a voucher and run the two-wallet sale. The browser signs only through disposable local accounts. The role fixture uses Anvil impersonation locally. Never expose the fork to a public interface.

```sh
anvil --host 127.0.0.1 --port 18752 --chain-id 11155111 --fork-url https://gateway.tenderly.co/public/sepolia --fork-block-number 12438865 --allow-origin http://127.0.0.1:3167 --mnemonic-random --silent
PGLITE_DIR="$(mktemp -d)" DATABASE_SCHEMA=market_sep_12438600 node scripts/sepolia.mjs env PONDER_RPC_URL=http://127.0.0.1:18752 pnpm --filter @market/indexer start:v1 --hostname 127.0.0.1 --port 42271
NEXT_DIST_DIR=.next-110fork SEPOLIA_INDEXER_URL=http://127.0.0.1:42271 node scripts/sepolia.mjs env NEXT_PUBLIC_RPC_URL=http://127.0.0.1:18752 RPC_URL=http://127.0.0.1:18752 pnpm --filter @market/web exec next dev --hostname 127.0.0.1 --port 3167
CANDIDATE_RUN=1 SEPOLIA_FORK_UI=1 SEPOLIA_110_UI=1 E2E_BASE_URL=http://127.0.0.1:3167 pnpm --filter @market/web exec playwright test e2e/v1-market.spec.ts --workers=1 --grep 'Sepolia (fork|roles|recovery|vouchers|custody)'
```

### Hosted Sepolia site

[Interactive application](https://sepolia.market.ripe.wtf) · [Documentation](https://market.ripe.wtf/docs)

Use a clean shell without a database URL for local PGlite. Netlify builds the interactive app for site `ripe-market-sepolia`. The production documentation project `ripe-market-v1` stays docs-only. Public configuration changes need a rebuild. Set `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` only for a project that allows this host. Set `ALCHEMY_API_KEY` as a production Functions secret on the Sepolia project only. It is used only for Alchemy’s `getNFTsForOwner`. Keep all RPC URLs on Tenderly.

### First sale

1. Connect a browser wallet on Sepolia. In **Test NFTs**, deploy [Market Prints](test-assets/README.md) or open a shared collection link. Mint one print for gas only.
2. Select **List print**, enter the ask, review the minimum seller proceeds, and approve the NFT and listing. The Action takes custody. At 0.01 ETH, a 1% fee and 5% royalty leave 0.0094 ETH seller proceeds. If the artist is the seller their combined credit is 0.0099 ETH.
3. Use another funded wallet to buy. **Buy NFT** delivers the NFT. **Buy the Action only** lets the buyer relist the Action or take delivery later. To undo an unsold listing, cancel the ask and take delivery.
4. Check **Yours** for credits, receipts, and withdrawals. Use the collection address and token ID in **Sell** if a print hasn’t appeared yet.

**Sell** uses Alchemy to find wallet NFTs. **Load more NFTs** follows the provider cursor, up to 100 results per page before filtering to ERC721. The first page also includes Tenderly transfer results for fresh mints and launch activity. The wallet deduplicates by contract and token ID. Listing review checks current ownership onchain through Tenderly.

If the first indexed lookup fails or no key is configured, Sell checks incoming ERC721 transfers and current ownership through Tenderly. The first scan covers the latest 1,200 blocks and up to 1,200 blocks from Market creation. **Search older transfers** reads another window. Each scan considers up to 48 candidates and may miss others in the same block. A failed later index page can be retried without losing loaded NFTs. Manual entry works independently.

**Listings** and **Offers** show current orders. **Actions** includes spent and expired Actions by default. Select **Live only** for outstanding, unexpired Actions. **Activity** reports the number of indexed events and distinct transactions loaded so far. It covers Market and Payments events, so independent NFT approvals and contract deployments without these events do not appear.

## Select a deployment

1. Obtain the verified Market, NFTPolicy and NFTListings addresses and deployed code hashes from one manifest. Never use a legacy release ID as the native identity.
2. Configure the [V1 indexer](apps/indexer/README.md) with those identities, `V1_PAYMENTS_ADDRESS`, the creation block and fresh storage. Run `pnpm --filter @market/indexer dev:v1 --port 42170`. Check readiness and the chain and Market at `/v1`.
3. In the web environment set `NEXT_PUBLIC_MARKET_V1=1`, `NEXT_PUBLIC_CHAIN_ID`, `NEXT_PUBLIC_NATIVE_MARKET_CHAIN_ID`, and the three address/hash pairs in [the example](apps/web/.env.example). Set `NEXT_PUBLIC_INDEXER_URL` to the V1 origin, without a path. Set `RPC_URL` and `NEXT_PUBLIC_RPC_URL` to the same chain. Local verification uses `http://127.0.0.1:18545` and chain 31337. For Ethereum use `https://mainnet.gateway.tenderly.co`.
4. Run `pnpm --filter @market/web dev`. For private marketplace testing leave `NEXT_PUBLIC_DOCS_ONLY` unset or zero. A docs-only build redirects other pages to the selected docs. Keep V1 disabled on existing public installations. Environment changes to public values require a new build.

## Signed journeys

| Destination | Market behavior |
| --- | --- |
| Listings, Offers, Actions | Indexed discovery. Sort listings by best gross ask, switch between table and grid, or filter by asset type. Named orders and positions are read directly on the Action screen. |
| Sell | Select wallet NFTs or enter the collection and NFT ID. Review each floor and approve only the selected NFTs. |
| Action | Buy and use, buy and hold, take delivery, trade a partial quantity, edit or cancel orders, transfer units, or sweep idle ETH. The app verifies NFT ownership after delivery. Generic target effects require independent verification. |
| Create | Build terms from a Solidity function or a complete specification. A custom policy or zero-price ask needs a separate listing after issuance. |
| Yours | Check holdings, stale bids, credits, receipt claims and activity. Deposit and withdrawal, transfer permissions and batch transfers are separate operations. |
| Docs | Seller and buyer diagrams, nine economic outcomes, contract reference and integration guides. |

```text
Wallet → NFT approval → NFTListings.list → Action holds NFT → seller holds unit
                                             │
                 cancel ask → seller keeps unit → take delivery → ownerOf readback
                                             │
                    sale → buyer holds unit → take delivery → ownerOf readback
                      │                              │
                      └→ Payments credit             └→ holder can claim receipt
                               ↓
                          withdrawal
```

For multiple calls the wallet must report atomic support and the node must simulate the full bundle. Otherwise choose separate transactions. An approval may survive a failed listing. Reconcile current custody and outstanding orders before resuming. A confirmed batch of listings is separate from a batch of ERC1155 transfers.

## Create and use a generic Action

Open `/create` before connecting a wallet. Enter a target and choose a compatible function, paste an ABI array, or enter a Solidity declaration. Set the source of each argument, supply, use limit, cost and expiry. Connect to review permanent terms and simulate issuance. A target that checks the caller must grant permission to the **Action address**. Creating or listing the Action cannot grant that permission.

On Sepolia the picker uses the published deployment ABIs where available. For other public targets on Sepolia or Ethereum, `/api/contract-abi` sends only the chain and target address to [Sourcify](https://docs.sourcify.dev/docs/api/#contract-lookup). Local chain lookups stay local. Pasted ABIs and declarations stay in the browser. Selecting a fetched function binds the lookup's runtime hash to the code checked at review. A proxy can change behavior while its own code remains identical.

Open `/action/<id>` with any V1 Action. The spec determines the controls. Repeated beneficiary and unit arguments share their inputs. A single allowed number is fixed. The page adds names only when a declaration matches the complete call rule. For missing or ambiguous matches it shows the selector and raw arguments. The holder can supply a declaration. No ABI is needed to use the Action.

## Try the print studio locally

Use the private V1 deployment and indexer described below. Keep the standard V1 web environment, including the local Market address and runtime hash. This demo uses a standalone Anvil node at `http://127.0.0.1:18545` on chain 31337. Run `forge build examples/market/PrintStudio.sol` in the Market contracts repository first.

From the client root, set `LOCAL_MANIFEST` to the absolute path of the private V1 deployment manifest and `STUDIO_ARTIFACT` to the absolute path of `out/PrintStudio.sol/PrintStudio.json`. The seeder needs a new output file. Keep the resulting fixture for the lifetime of that chain.

```sh
studio_dir=$(mktemp -d)
export STUDIO_MANIFEST="$studio_dir/studio.json"
pnpm --filter @market/protocol exec tsx scripts/print-studio.ts "$LOCAL_MANIFEST" "$STUDIO_ARTIFACT" "$STUDIO_MANIFEST"
export NEXT_PUBLIC_LOCAL_DEMO="$(cat "$STUDIO_MANIFEST")"
NEXT_DIST_DIR=.next-studio-local pnpm --filter @market/web exec next dev -H 127.0.0.1 -p 3146
```

Open [Print studio](http://127.0.0.1:3146/studio). The picker uses three disposable accounts from the local node. The local wallet verifies the node and contract code before sending to Market or Payments. Confirmation submits immediately. Keep this server on loopback. The sample wallet does not handle NFT approvals or external contracts.

Buyer A can buy Ink, set a hue, then list Ink for Buyer B. Try Negative and mint a Print before switching wallets. After B changes the hue, compare the live proof with the earlier print. The studio reads its own artwork and links directly to the generic Action pages. The fixture supplies the three verified call declarations and addresses. A duplicate Action created with identical terms has no authority over this press.

For a scripted pass on a **fresh** studio, run `E2E_BASE_URL=http://127.0.0.1:3146 pnpm --filter @market/web exec playwright test e2e/print-studio.spec.ts --project=desktop` with the same `STUDIO_MANIFEST` exported. This spends local units and leaves two prints and an active resale listing. The test switches to a phone viewport for the second buyer.

## Prefill a numeric Action input

Any application can link to `/action/<id>?chain=<chainId>&market=<market>&action=<id>&number=<uint256>`. The signing form offers this editable input for a matching variable uint256. The link cannot choose a transaction, bypass simulation or confirm.

## Read-only inspector

The protocol module is packages/protocol/src/native.ts. It binds reads to explicit chain ID, Market address and deployed runtime hash, anchors reads to a fresh uncached block, reads canonical action provenance and exact terms, and distinguishes unknown external authority from a passing required policy.

The inspector supports named orders and paginated gross ask/bid inspection, action and receipt inspection, exact creation and creation-plus-ask, listing and cancellation, funded bid, checked replacement and cancellation, acquisition, combined acquisition and execution, acceptance of a named bid, owned exercise, surplus sweep, receipt claim, single and batch transfer, operator approval, credit deposit and withdrawal. The explicitly configured canonical NFT helpers also support discovery and atomic listing. Each typed plan identifies the actual account, target, call data, transaction value and applicable order ID, deadline, price, seller minimum, execution funding and recipient. The preview displays observed block numbers, exact gross/net and deductions, expected credit release and simulation result. NFT fee and royalty labels require verified canonical policy identity; generic policy deductions are not automatically labelled as fees or royalties.

Use the exact approved deployment configuration, never the December 7 deployment or older order API. The preview intentionally fails closed until all three NEXT_PUBLIC_NATIVE_MARKET settings are provided. Optional NFT helper identity settings in apps/web/.env.example must match the approved deployment to enable their respective paths. No public address or secret is supplied.

## Marketplace acceptance requirements

The owner approved V1-1 through V1-9 on December 16, 2026 for Market contracts `ec49f8f`. The source of these requirements is the Market repository's `docs/market/INTEGRATION.md`, “Seller proceeds and custody”. These checks apply to the signing application. The current inspector simulates calls only.

- **V1-3 · Protect proceeds.** Show gross, deductions, expected net and the enforced minimum. Default to the reviewed seller net per unit for asks and NFT listings, or total net for a bid fill. Never infer zero from a failed read or lower a floor on refresh. A lower floor requires the seller's choice. Confirm zero explicitly. A 1 ETH listing with 1% fee and 2.5% royalty must retain its 0.965 ETH floor if royalties rise.
- **V1-2 · Distinguish cancellation from retrieval.** Standard NFT listings use the configured policy and zero Action deadline. After cancellation show custody until the holder executes and ownership is verified. Default to combined purchase and verified delivery. Separate purchases acquire the right and can settle while delivery is unavailable.
- **V1-5 · Explain expiry before deposit or purchase.** Expiry creates no refund. For generic expiring custody, identify and demonstrate an independent recovery path or require explicit acceptance of intentional permanent commitment. Otherwise do not offer the flow. Never imply Market can rescue unrelated deposits.

## Replace a funded bid

Select **Replace funded bid** and **Read my bid**. Edit the outstanding quantity and price. The planner checks the order ID and remaining quantity shown at selection. A fill, cancellation or replacement requires reviewing the bid again.

```ts
const { order } = await native.nativeOrder(pub, deployment, id, "bid", account)
// Preserve these values while the bidder reviews the change.
const plan = await native.planNativeOperation(pub, deployment, account, {
  kind: "replaceBid", id, expectedOrderId: order.orderId, expectedRemaining: order.quantity,
  quantity: 4n, price: 2n * 10n ** 18n,
})
await native.simulateNative(pub, deployment, plan.call)
```

For seven outstanding units at 1 ETH each, this edit reuses 7 ETH and sends 1 ETH. The new bid commits 8 ETH. Lowering it to 6 ETH instead would send zero and credit 1 ETH to the bidder in Payments. Existing credits stay separate. A replacement gets a new order ID and loses its earlier place among bids at the same price. Indexers should replace the previous record for this Action and bidder on `BidSet`. Partial fills preserve the ID.

Expired or exhausted Actions have empty best prices. Named orders and stored pages still show unfilled commitments. Use `cancelBid` to release any remaining bid escrow to Payments.

## Build and read one invocation

`actions` and `native` are exports of `@market/protocol`. The builder returns the same 15 fields accepted by the existing planners. Use one exact ABI function item, including the parameter types of the intended overload.

```ts
import { actions, native } from "@market/protocol"
import { parseAbiItem } from "viem"

const transfer = parseAbiItem("function transferFrom(address from, address to, uint256 tokenId)")
const spec = actions.defineAction({
  target: collection,
  targetHash: reviewedRuntimeHash,
  fn: transfer,
  args: [actions.Self, actions.Beneficiary, 2n],
  surplusRecipient: treasury,
})

const plan = await native.planNativeOperation(pub, deployment, account, {
  kind: "create", owner: account, spec, price: 0n, minNet: 0n,
})
await native.simulateNative(pub, deployment, plan.call)
```

This simulates a generic delivery right. The collection must grant custody separately. Canonical NFT discovery and verified delivery additionally need the configured NFT policy, its runtime hash and the expected fee configuration. The native NFT listing flow supplies those terms.

```text
transferFrom(Self, Beneficiary, 2)   ← rule from spec()
              ↓         ↓       ↓
transferFrom(Action, recipient, 2)   ← one call from preview()
```

```ts
const position = await native.inspectNativeAction(pub, deployment, id)
const rule = actions.describeAction(position.spec, transfer)
const sameInvocation = actions.matches(position.spec, spec)
const sameSpecification = actions.sameTerms(position.spec, spec)

// For an existing buy-and-exercise or exercise plan, use its own terms and preview.
if (exercise.position && exercise.invocation) {
  const display = actions.describeAction(exercise.position.spec, transfer, exercise.invocation)
  const sendsTwo = actions.previewsAs(exercise.invocation, transfer, [actionAddress, recipient, 2n])
}
```

- `matches` compares the target address, selector, ordered sources, literals and number bounds. `sameTerms` also compares pins, supply, use limits, execution payment, expiry, surplus and policy. Check issuer, market identity, custody or grant, quote and final effect independently.
- `describeAction` exposes `rule`, `slots`, `matched` and `resolved`. A matching ABI means the rule round-tripped under the supplied declaration. The SDK never guesses a name from a selector. Unknown or incompatible declarations show the raw rule. A missing or incompatible preview leaves `resolved` null. `previewsAs` compares concrete ABI bytes for one choice.
- Use up to eight flat inputs. Address inputs accept an address, `Self`, `Holder` or `Beneficiary`. Unsigned integers accept bigint literals, `Units` or one `number(min, max)`. A boolean accepts true, false or a number bounded to 0 and 1. Fixed bytes use exactly the declared length. Tuples, arrays, signed integers and dynamic bytes remain outside the builder. The raw path keeps the core’s eight-word limit.
- Defaults are one consumable unit, one unit per exercise, no deadline, no execution payment and no policy. Override `supply`, `maxUnits`, `consumable`, `deadline`, `valuePerUnit` or the policy fields as needed. A positive execution payment requires a payable declaration. The separately chosen `surplusRecipient` becomes `surplusTo`.

### Use the inspector

On `/native-preview`, inspect an ID and optionally paste a Solidity function declaration. Discovery through the configured NFT policy supplies the transfer declaration. Compare the rule with the exact target calldata after simulating an exercise. Creating an Action uses **Build terms** to read the target code hash at the observed block. Review the hash and source choices. Switch to the raw specification to copy and customize all fields. The inspector simulates only.

## Caller-funded execution

Use the 15-field `Spec` and runtime hashes from the Market commit pinned by the native integration workflow. The previous `cancelable`, `backingPerUnit`, `backingSpentPerUnit` and `refundTo` fields are rejected, even when false or zero. The `spec()` selector stayed the same, but the tuple changed. Rebuild saved terms and quotes before use. Regenerate predictions, commitments and transaction data for the new deployment. Existing immutable actions retain their original terms.

- Creation and creation with an ask accept no ETH.
- The caller supplies exactly `Action.executionValue(unitsUsed)`, equal to `valuePerUnit * unitsUsed`. A combined purchase adds the gross price of all units bought. The target receives the full execution payment.
- Only successful consumable exercise reduces outstanding supply. At a settled block, issued minus outstanding counts units exercised for consumable actions. Reusable exercise leaves supply unchanged.
- At a finite deadline, native trading and exercise end. Outstanding units stay transferable. Expiry pays no ETH and produces no receipt. Cancel stale asks and recover funded bids separately. There is no voluntary burn.
- On `execute` and `buyAndExecute`, ETH received by the Action during the target call becomes Payments credit for the exercising account after verification. This includes change and outputs from zero-value calls. The beneficiary may receive a separate asset. A helper that exercises must be able to withdraw its credit.
- Quote the full execution payment up front. The return depends on the target. After success, inspect Payments credits and the target result separately. A receipt claim does not withdraw ETH.
- Anyone may trigger a sweep of the idle Action balance to the fixed `surplusTo` as Payments credit. This includes funds sent before execution, in the purchase receiver hook or after execution. A sweep leaves credits and deposits held elsewhere untouched.

The return rule changed after Market `6d0badf` without an ABI change. Bind to the matching deployment and runtime hashes before relying on it. Existing deployments keep the earlier behavior.

The optional manual workflow needs the pinned core revision on the remote and a disposable Anvil-only signer supplied by the runner. It covers the protocol adapter, not the live wallet UI. Local checks use an isolated private deployment.

## Prior qualification

Exact tested client source: cf1c0dcdccbc302b07a3e6b1fda60206b1517b96. Exact core source: a543c3ca644e4f1ec5a49f9492d327bb47becd84. [Successful client run](https://github.com/ripe0x/market-client/actions/runs/48832136429).

The native ABI subset is compared with compiled canonical Market, Action, Payments, NFTListings and NFTPolicy. Both workspace TypeScript checks, five unit tests, one ABI comparison test and two private canonical-deployment integration tests passed. The lifecycle test simulates every supported native operation with observed chain state and verifies no transaction is mined by simulation. Explicit fixture transactions are separately confined to local Anvil. The NFT test creates a real local royalty-bearing NFT listing and observes the exact 1 ETH gross, 0.94 ETH seller net, 0.01 ETH native fee and 0.05 ETH royalty. No wallet signing or broadcast is performed by the preview. The preceding run revealed cached block-number reads after fixture transactions; native reads now use an uncached head, with regression coverage.

## Boundary

The build flag selects V1 or the existing marketplace. A build uses one deployment family. Old orders and offers cannot be migrated by relabeling their IDs. In V1 a bid targets an issued Action. A collection-wide or pre-issuance offer requires a separate application design. Public signing and real wallet interoperability remain release checks. The old client must not be retargeted to the native deployment. A simulation checks observed state, not future execution or arbitrary external target honesty.

## Read a position before acting

Inspect outstanding supply, external authority and execution cost separately. A passing `requireAvailable()` check without a policy verifies target code identity only. Prepayment, redemption terms and custody are application-specific. Expired units can still move. The preview can prepare receipt claim or withdrawal for the connected account when eligible. Each shortcut fills the form for another simulation and never submits it.

A purchase preview identifies the seller, holder, units exercised and newly acquired units retained. A reusable exercise keeps the units. A consumable exercise leaves a permanent record whose holder can later claim a transferable token. If that holder is a buyer contract, use its authenticated claim method. Verify the target effect independently. An unknown grant remains unknown even after a successful simulation.

### Private preview coverage

Use a fresh chain 31337 at `http://127.0.0.1:18545` with the canonical private deployment, its 1 ETH Rate ask and the native lifecycle fixture. Point the preview at that RPC and configure the verified runtime identities from the private manifest. The browser uses a read-only RPC connection to that node's unlocked accounts. The first account must have settled credit and be able to buy Rate.

- Set `MARKET_NATIVE_LOCAL_MANIFEST`, `MARKET_NATIVE_LOCAL_NFT_ARTIFACT` and `MARKET_NATIVE_ARTIFACTS` to the deployment manifest, LocalNFT artifact and compiler output respectively. Run `pnpm --filter @market/protocol exec vitest run test/actions.test.ts test/native.test.ts test/native-abi.test.ts test/native-local.test.ts` once on the fresh fixture.
- The local lifecycle test creates three consumable units, exercises two for 1,000 wei each, advances Anvil to the deadline and transfers the expired unit. The browser discovers the first account’s unclaimed receipt and source action from the resulting `Executed` log.
- With `E2E_BASE_URL` set to the local web origin, run `pnpm --filter @market/web exec playwright test e2e/native-preview.spec.ts`. Both desktop and mobile check keyboard operation, error focus, stale results and exact simulations. The head must remain unchanged while each browser case runs.

### Signing application checks

After the native lifecycle fixture, run `pnpm --filter @market/indexer exec vitest run test/v1-local.test.ts` with `V1_INDEXER_URL` pointing to the indexer. Run before any other chain writes. For the signed journeys also set `MARKET_NATIVE_ARTIST_PRINT_ARTIFACT` to the ArtistPrint artifact from the frozen repository's `test/market/Collect.t.sol`. Set `MARKET_NATIVE_COLOR_ARTIFACT` to the compiled `ColorField.sol/ColorField.json` from `examples/market/ColorField.sol` to include the two-wallet generic purchase and use case. Run the browser cases together with `pnpm --filter @market/web exec playwright test e2e/native-preview.spec.ts e2e/v1-market.spec.ts --workers=1` on the private local services. The inspector tests are read-only. The V1 application tests use unlocked local accounts on chain 31337. No private keys are needed in the browser. The provider does not claim atomic batching support.

### Things that don't make sense

A passing receiver hook alone cannot show whether the recipient can later exercise or transfer its units.
