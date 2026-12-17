# Market indexer

## Native Market V1

Run the `v1/` Ponder project against one deployment. Use the same public
`NEXT_PUBLIC_NATIVE_MARKET_CHAIN_ID`, `NEXT_PUBLIC_NATIVE_MARKET_ADDRESS` and
`NEXT_PUBLIC_NATIVE_MARKET_RUNTIME_HASH` as the client. Supply both
`NEXT_PUBLIC_NATIVE_NFT_POLICY_ADDRESS` and `NEXT_PUBLIC_NATIVE_NFT_POLICY_RUNTIME_HASH`
to enable NFT classification. Without that pair the index only describes generic Actions.

Set `V1_PAYMENTS_ADDRESS` to the Market's Payments contract and `PONDER_START_BLOCK` to
the Market creation block or earlier. Setup checks chain, Market runtime, Payments
identity and the configured NFT policy's runtime and Market. Historical reads require
an RPC that can serve contract state at each creation and ask block. Mainnet uses
`https://mainnet.gateway.tenderly.co`. Set `PONDER_RPC_URL` on Sepolia.

Use a dedicated database per deployment and a fresh directory for each local chain.
Supply `DATABASE_URL` and a separate `DATABASE_SCHEMA` for Postgres. With no
`DATABASE_URL`, Ponder uses PGlite. For an Anvil deployment with the identities
exported above, run from the workspace root:

```sh
PONDER_START_BLOCK=0 PONDER_RPC_URL=http://127.0.0.1:18545 \
PGLITE_DIR="$(mktemp -d)" DATABASE_SCHEMA=market_v1_local \
pnpm --filter @market/indexer dev:v1 --port 42170
```

Use `start:v1` for a persistent deployment. Set `WEB_ORIGIN` to a comma-separated list
of allowed browser origins when needed. Ponder serves `/health` and `/ready`.

### Read API

- `GET /v1` returns `chainId`, `market`, indexed `block` and `timestamp`, `items`
  (Actions and their books), `credit`, `receipts`, `activity` and `next`. Big integers,
  IDs and wei use decimal strings. The endpoint returns 503 before the first head.
- `account=0x…` includes positive balances and orders made by that address, even
  after expiry. Receipts include the exercising holder's history and any collectible
  held now. Activity covers events involving that address. Only Payments credits
  and withdrawals affect `credit`. A BidSet amount is the full replacement escrow.
- Filter by decimal Action `id`, or by `collection` with optional decimal `tokenId`.
  `live=1` requires remaining supply and an open deadline. `listed=1` and `offered=1`
  also require a posted ask or bid respectively. Use `sort=lowest` or `sort=highest`
  with `listed=1` to order by each Action's lowest ask. Default order is newest.
  Each book includes its first 20 orders per side by price and order ID plus the
  queried account's order if outside that range.
- `GET /v1/collections` gives deployment identity, `items` with `collection` and
  historical Action `count` for the configured NFT policy, and `next`.
- Both routes take `limit` (1–100, default 40) and `offset` (default 0). Follow the
  numeric `next` offset until null. In a live feed, `next` follows Actions only.
  Otherwise it advances across Actions, receipts and activity in parallel.
  Concurrent writes can move records between pages.

Discovery is advisory. A live Action can fail execution, a posted order can fail a
quote and NFT custody can change independently of the index. Compare deployment
identity, read current on-chain custody and authority, and simulate the exact call
before submitting a transaction.

The read-only integration check uses the chain left by both protocol
`test/native-local.test.ts` cases, including the LocalNFT case. Keep Anvil on
127.0.0.1:18545 and export the same `MARKET_NATIVE_LOCAL_MANIFEST`, then run:

```sh
V1_INDEXER_URL=http://127.0.0.1:42170 pnpm --filter @market/indexer exec vitest run test/v1-local.test.ts
```

## Legacy scores-v1 indexer

A Ponder indexer over one Market deployment. It serves the owned-orders model where a listing
sells its order's Actions token (`scores-v1`: D516 with D517 to D524): every order is owned through
its Actions token, minted at activation, kept as a record when it executes and burned at cancel or expiry, and a sale sells that token at an asking price. It
reads only events the configured Market, Order clones and action implementations emit, so an order
never enters the index unless Market announced it.

### Release selection

`PONDER_CHAIN_ID` and `PONDER_RELEASE_ID` select one protocol deployment manifest. Local
development defaults to `scores-v1`. This build only serves `scores-v1`; the historical `legacy-v1`,
`rights-v1`, `actions-v1`, `owned-v1` and `sales-v1` releases use different ABIs and keep their own indexer at
the old protocol commit. A public candidate is rejected until its manifest records a verified
deployment, and it must use its own `DATABASE_SCHEMA`; never point this release at a legacy schema.

All API responses carry `x-market-deployment` (exposed through CORS). `/api/status` also returns
`deploymentId` and `releaseId`. A client must compare that identity with its selected deployment
before trusting indexed records: chain id alone does not distinguish two releases. Every address
the API returns is an unauthenticated hint; the client re-verifies an order on chain (Market
`isOrder` plus the committed action codehash) before any write.

For a local rehearsal, supply the RPC URL printed by the local chain process:

```sh
PONDER_CHAIN_ID=31337 PONDER_RELEASE_ID=scores-v1 \
PONDER_RPC_URL=http://127.0.0.1:8645 \
PGLITE_DIR=/private/tmp/market-sales-local \
DATABASE_SCHEMA=market_sales_local \
pnpm --filter @market/indexer start --port 42069
```

`start` compiles once and runs production indexing without hot reloading; prefer it for a stable
rehearsal. `dev` is useful while editing. Tests use isolated temporary databases, random local
ports and `start`, so they never touch a preview or public database.

### What is indexed

- **Discovery.** Orders enter only through the selected Market's `Created` event. Each order's
  bound action is classified against the deployment's known implementations and its `config`
  decoded; an order whose config does not decode, or whose collection is not ERC721, is kept but
  shown only to its issuer. No action call or third-party NFT service is needed.
- **Owner.** The Actions `Transfer` events track ownership: the mint (from zero) at activation sets
  the first owner, in-flight transfers move it (including a `Buy`, which hands the order's Actions
  token to the buyer), and the burn (to zero) at the end leaves the ending owner (the order's
  residual) in place for recovery and display. `ownerExecutes` marks orders only the owner may
  execute (reserved actions with `ownerOnly`; a sale's claim is always owner-only).
- **Asking price (D516).** A sale's config schedule is the initial ask, bound to the activation
  owner; `AskSet`/`AskCanceled` record each later owner's own. The effective ask is served as
  `ask` with `active` computed at the request time (a non-zero setter still owns the token, the ask
  is unexpired, the order is live), and a sale's `priceNow` comes from it.
- **Settlement.** `Exchanged` is recorded as a fill with the price, fee, royalty and proceeds
  split; the owner is paid. A buy-and-claim and a bid deliver the NFT (`delivered: "nft"`); a plain
  `Buy` moves only the order's Actions token (`delivered: "actions_token"`) and leaves the order
  live. `Claimed`, reserved `ActionPerformed` and all payment events become account history.
- **Credits and recovery.** `Credited` / `CreditWithdrawn` are summed per account and beneficiary
  and survive the token burn, so an issuer's accrued proceeds and recovery stay inspectable.
- **Head polling.** Effective expiry is derived from the exclusive deadline at query time, so it
  needs no event. A bounded Multicall3 poll at the head refreshes ETH balance, NFT escrow and the
  advisory quote (which flags a sale blocked by its active ask's `maxRoyaltyBps`) for open orders only.

### API

- `GET /api/status` — deployment identity, indexed head block and readiness.
- `GET /api/listings` — live or past sales, filterable by collection, with paging and sort.
- `GET /api/collections`, `GET /api/collections/:nft` — per-collection floor, top offer and volume.
- `GET /api/collections/:nft/offers` — standing bids on a collection, highest-first.
- `GET /api/tokens/:nft/:id` — the token's latest sale order (its listing, even if not for sale),
  its offers and recent fills.
- `GET /api/orders/:address` — one order at a point in time.
- `GET /api/accounts/:address` — an order's full backing account: credits and history, after burn.
- `GET /api/accounts/:address/positions` — the live sale orders an account owns (for sale or not,
  including bought-and-unclaimed) and its bids: `listings` and `offers`.
- `GET /api/accounts/:address/activity` — the account's fills.
- `GET /api/search` — collections and tokens by name, symbol, address or `name #id`.

Every status and price is computed at the request's `at` (default: the last indexed head). Quotes
and indexed eligibility are advisory; supported writes authenticate live chain state before signing.

Run the local Anvil + Ponder integration coverage with:

```sh
pnpm --filter @market/indexer test
```
