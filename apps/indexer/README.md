# Market indexer

A Ponder indexer over one Market deployment. It serves the owned-orders model where a listing
sells its order's Actions token (`scores-v1`: D516 with D517 to D524): every order is owned through
its Actions token, minted at activation, kept as a record when it executes and burned at cancel or expiry, and a sale sells that token at an asking price. It
reads only events the configured Market, Order clones and action implementations emit, so an order
never enters the index unless Market announced it.

## Release selection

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

## What is indexed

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

## API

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
