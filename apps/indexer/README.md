# Market indexer

A Ponder indexer over one Market deployment. It serves the owned-orders model (`owned-v1`, D514):
every order is owned through its Actions token, minted at activation and burned at the end. It
reads only events the configured Market, Order clones and action implementations emit, so an order
never enters the index unless Market announced it.

## Release selection

`PONDER_CHAIN_ID` and `PONDER_RELEASE_ID` select one protocol deployment manifest. Local
development defaults to `owned-v1`. This build only serves `owned-v1`; the historical `legacy-v1`,
`rights-v1` and `actions-v1` releases use different ABIs and keep their own indexer at the old
protocol commit. A public candidate is rejected until its manifest records a verified deployment,
and it must use its own `DATABASE_SCHEMA`; never point this release at a legacy schema.

All API responses carry `x-market-deployment` (exposed through CORS). `/api/status` also returns
`deploymentId` and `releaseId`. A client must compare that identity with its selected deployment
before trusting indexed records: chain id alone does not distinguish two releases. Every address
the API returns is an unauthenticated hint; the client re-verifies an order on chain (Market
`isOrder` plus the committed action codehash) before any write.

For a local rehearsal, supply the RPC URL printed by the local chain process:

```sh
PONDER_CHAIN_ID=31337 PONDER_RELEASE_ID=owned-v1 \
PONDER_RPC_URL=http://127.0.0.1:8645 \
PGLITE_DIR=/private/tmp/market-owned-local \
DATABASE_SCHEMA=market_owned_local \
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
  the first owner, in-flight transfers move it, and the burn (to zero) at the end leaves the ending
  owner (the order's residual) in place for recovery and display. `ownerExecutes` marks orders only
  the owner may execute (covered purchases, and reserved actions with `ownerOnly`).
- **Settlement.** `Exchanged` (sales and bids) and `Purchased` (covered) are recorded as fills with
  the price, fee, royalty and proceeds split. A sale pays the owner; a covered purchase credits the
  issuer. Reserved `ActionPerformed` events and all payment events become account history.
- **Credits and recovery.** `Credited` / `CreditWithdrawn` are summed per account and beneficiary
  and survive the token burn, so an issuer's accrued proceeds and recovery stay inspectable.
- **Head polling.** Effective expiry is derived from the exclusive deadline at query time, so it
  needs no event. A bounded Multicall3 poll at the head refreshes ETH balance, NFT escrow and the
  advisory quote (which flags a sale blocked by its `maxRoyaltyBps`) for open orders only.

## API

- `GET /api/status` — deployment identity, indexed head block and readiness.
- `GET /api/listings` — live or past sales, filterable by collection, with paging and sort.
- `GET /api/collections`, `GET /api/collections/:nft` — per-collection floor, top offer and volume.
- `GET /api/collections/:nft/offers` — standing bids on a collection, highest-first.
- `GET /api/tokens/:nft/:id` — a token's best listing, its offers and recent fills.
- `GET /api/orders/:address` — one order at a point in time.
- `GET /api/accounts/:address` — an order's full backing account: credits and history, after burn.
- `GET /api/accounts/:address/positions` — orders an account owns or issued: `listings`, `offers`
  and `purchases` (covered and reserved).
- `GET /api/accounts/:address/activity` — the account's fills.
- `GET /api/search` — collections and tokens by name, symbol, address or `name #id`.

Every status and price is computed at the request's `at` (default: the last indexed head). Quotes
and indexed eligibility are advisory; supported writes authenticate live chain state before signing.

Run the local Anvil + Ponder integration coverage with:

```sh
pnpm --filter @market/indexer test
```
