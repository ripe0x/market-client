# Market 1.0 on Ethereum · January 1, 2027

[market.ripe.wtf](https://market.ripe.wtf) serves Market 1.0 only, from `933ab0d`, Netlify deploy `6b387e3a388b9b5ce12e6ae1`. Market is `0x677B56222b6Ee04A4EA8A1aA10bb6644801Ea03D` from block 26,762,035. The [manifest](apps/web/public/docs/mainnet-1.0.json) came from the owner's seven finalized receipts through `scripts/verify-market-1.py`, and the live copy is byte-identical.

**Index.** `fly deploy -c apps/indexer/fly.mainnet.toml` moved `market-indexer-mainnet` to Market 1.0 in schema `market_1_26762035`. It serves two Actions, Income and Rate, and their four activity rows, with the site's origin allowed. The Market 1.1.0 schema is still in the database, unused.

**Checks.** Type checks, 64 web tests and the Ethereum build passed. Live: no page carries an earlier address or version, the removed paths return 404, activity and the contracts page render on desktop and mobile. No wallet transaction has been made through the Ethereum site.

**Deploying.** Use `netlify deploy --filter @market/web --prod --site <id>` in one step. A separate `netlify build` followed by `netlify deploy --no-build` published pages without static files, and the site was unstyled for about two minutes until the one-step deploy replaced it.

# Market 1.0 only · January 1, 2027

The owner decided that no earlier release is supported anywhere. The app now holds one Market per network. Removed: the Sepolia 1.1.0 and 1.0.0 manifests, the Ethereum 1.1.0 manifest and its JSON route, both older ABI sets, the 1.1.0 build and verify scripts, the 1.1.0 browser spec, the footer link to the 1.1.0 build and the cross-release banner and deposit warning. `scripts/market-1.mjs` no longer compares against an earlier manifest.

**Ethereum.** The build reads `apps/web/public/docs/mainnet-1.0.json`, which exists only after deployment, and uses the persistent index at `https://market-indexer-mainnet.fly.dev`. `Dockerfile.indexer` starts that index for Market 1.0 through the same script. The live Ethereum site and index still serve 1.1.0 until the 1.0 build replaces them. Run locally against Market 1.0 on Sepolia, the same index code returned the same listings, receipts and activity as the site's log replay.

**Checks.** Type and style checks and 64 web tests passed. [sepolia.market.ripe.wtf](https://sepolia.market.ripe.wtf) runs `8ae7394`: no page carries an earlier address or link, the removed paths return 404 and `/1.1.0` reports that the version is unavailable. The private-fork browser suite was not rerun.

# Market 1.0 on Sepolia · January 1, 2027

Local branch `release/market-1.0`. [sepolia.market.ripe.wtf](https://sepolia.market.ripe.wtf) runs it at `b126aab` against Market `0x52aafE2FdF1212F3EEa117595D06448ECcdbf53F`, deployed from block 12,457,583. The [manifest](apps/web/public/docs/sepolia-1.0.json) came from seven finalized receipts through `scripts/verify-market-1.py`. Ethereum still runs Market 1.1.0 and nothing here changes it. [Setup and commands](NATIVE-INTEGRATION.md#market-10).

**What changed for people.** Buying through the app uses `purchase`, so the seller's whole balance reaches their wallet in the buyer's transaction. Account activity calls that Paid to wallet. About Market explains it under Get paid. The footer links a Market 1.1.0 build at its own address for older balances, receipts and listings.

**Index.** The old 1.1.0 site's index had been failing: Netlify's reads were throttled partway through the log scan, and the fallback node has pruned logs that old. The scan now waits a quarter second between requests, and a 1.1.0 build with that change works again. The scan still grows with history, so Sepolia needs a persistent index within days to weeks. The failure reason is now logged.

**Checks.** Type and style checks and 64 web tests passed. On a private fork of the live deployment, 20 browser checks passed across desktop and mobile and the cross-version custody check was skipped, because one build serves one release. They ran on the build before the scan pacing and the new footer address. The hosted site was read on desktop and mobile. No purchase has been made on public Sepolia. A seller that refuses ETH was checked against the contracts on a fork, not in the browser.

**Not done.** No Ethereum manifest, index or build. `scripts/market-1.mjs mainnet` points the app at the same log replay, which will not last on Ethereum. The older sales indexer test did not run in this worktree.

# Interface copy fixes · December 31, 2026

Local branch `claude/copy-review`, based on `c9028ef`. Deployed to sepolia.market.ripe.wtf only. `CLAUDE.md` holds the copy rules.

**Why Market is, tightened.** Five short paragraphs: permission made tradable, one background color change the buyer can make, keep or sell, the called contract decides and only the holder uses, contracts can read, buy and use like the CryptoPunks market, and an unchangeable core anyone can build on. Type and style checks, 62 web tests and the live read only suite passed. The fork suite wasn't rerun for this copy only change.

**About Market.** How it works is now About Market, in the footer, the home intro and the page title, at the same /help address. It opens with Why Market is, drawn from the posted Market thread: owning something and being allowed to do something are separated, the background color edit that can be held and resold without changing the artwork, each Action's own address and the target's control, contracts reading and buying like the CryptoPunks market, and the unchangeable core with no administrator or approval for new kinds of Action. Type and style checks, 62 web tests and all 20 private Sepolia fork checks passed on a fresh fork. The read only check that follows the footer link now looks for About Market.

**Account outage notice.** With the index down, the account page says Market data is temporarily unavailable once, under the balance, instead of three times plus an out of date note. Receipts and activity reappear when their data loads. Checked by screenshot on desktop and mobile. Type and style checks, 62 web tests and all 20 private Sepolia fork checks passed on a fresh fork.

**Outage and uncertain submission.** Sell now says when the index is unavailable, with Retry, instead of silently dropping NFTs and Actions already in Market. On a fresh fork the index was blocked and then hung in the browser: home, search, item activity, account and Sell each showed the outage and recovered without a reload. A wallet that returned a hash that never landed left the review on Confirming with a link to the transaction and no second send. A wallet that broadcast and then errored showed Your wallet didn’t confirm whether this was sent, offered no retry, and the refreshed item showed it used.

Checks: type and style checks, 62 web tests, and all 20 private Sepolia fork checks on desktop and mobile on a fresh fork at block 12,438,865.

**NFTs outside Market.** A link to an NFT that isn't in Market opens the item layout instead of a one row list: artwork, collection, Not in Market, the current owner, Sell this NFT for the owner, and Earlier in Market for past items with their history and receipts. Links to NFTs in Market still go straight to the Action.

Checks: type and style checks, 62 web tests, and all 20 private Sepolia fork checks on desktop and mobile on a fresh fork at block 12,438,865. Screenshots covered owner, visitor and a token that doesn't exist. The phone gutter fix came after the fork run and was checked by screenshot.

**Item and history pass.** The item page hides All listings and offers when it would only repeat the price and offer above it. A delivered NFT says Delivered and This NFT has left Market, names its current owner, and gives the owner a Sell link that opens the listing form. History says collected for NFTs instead of used, shortens receipt numbers, and lists an Action's receipts under its activity with Claim for the holder.

Checks: type and style checks, 62 web tests, and all 20 private Sepolia fork checks on desktop and mobile on a fresh fork at block 12,438,865. Screenshots covered the item page as owner and visitor, a delivered NFT, item activity, an empty search, an empty account and a rejected wallet request. On a fork left idle the review can report that the time limit changed, because the fork's clock runs ahead of its last block. Mining a block cleared it. Live Sepolia mines every 12 seconds.

**Shell and Sell pass.** The header adds Browse next to Sell. Home opens with a Listings title, one line on what Market is and a How it works link. Footer links sit together on the left with the version link on the right, and the header and footer line up with the 1440 pixel content column. On phones the wallet address shortens instead of wrapping. Search results use the home rows and prices. Sell is one picker: wallet NFTs, plus NFTs and Actions already in Market, which open their item page to list or edit the price. Help starts with what Market is.

Checks: type and style checks, 62 web tests, and all 20 private Sepolia fork checks on desktop and mobile at block 12,438,865. Header and home edges were measured at 2330, 1440 and 390 pixels wide. The mobile header and Sell tile fixes came after the fork run and were checked by screenshot.

- **Errors.** Contract, wallet and RPC errors go through `apps/web/lib/rpcError.ts`. Raw library text no longer reaches the main app. The transaction inspector is unchanged. If a wallet fails without clearly refusing, the app says to check the wallet before trying again.
- **Unknown calls.** The warning moved from every item and form to the review step. It still appears for every call the app can't match to a verified interface.
- **Buyer review.** The fee and royalty moved into the seller details. Labels are Market fee and Royalty.
- **Index outages.** The first failed read shows that data is unavailable. The page keeps retrying without returning to a loading message.
- **Accuracy.** Help says the creator writes the description. Buying to use later says the units are kept if a use fails.
- **New Action.** Review now simulates creating the Action and using one unit in the same block, with nothing sent. If the use fails, the default becomes creating without a listing and selling takes an explicit List anyway. When buyers choose a number, a failed sample isn't proof, so the review only says which values failed. If the test can't run, the review says so. A pass covers sampled inputs at that block, so the review never presents it as a guarantee.
- **Expected result.** Reviewing an Action purchase or use lists the NFTs, coins, ETH and Market balance it would move, read from a simulation of the reviewed transaction. Contracts write their own logs, so a dishonest one can misreport its own tokens. Names always appear with the contract address. A known 1 wei transfer in each simulation shows whether the node reports ETH. Without it the review says ETH couldn't be checked.
- **Item page.** A listed Action with no number to choose is tested with a placeholder buyer. A failure shows a warning and never disables buying, since the placeholder may lack access a real buyer has. Mainnet uses the shared read API, cached for 60 seconds.

Checks: web type check, style check and 62 web tests. All 16 private Sepolia fork checks passed on desktop and mobile at block 12,438,865, then the test NFT flow ran again after a final fix to its error handling. A hung index was simulated in a browser. The local protocol suite that asserts the two labels was updated but not run. No public transaction was sent.

The New Action test, expected result and item page warning came later. The full private fork selection then ran again with 20 checks on desktop and mobile. 19 passed. The last failed because the new preview check had funded an account the recovery check expects to be empty. After separating them, both passed on a fresh fork. Previews were also read on public Sepolia for three of the four named listings. The mainnet read route returned correctly for the exhausted canary Action. No live mainnet listing exists to test. The older chain 31337 creation check was updated but not run.

**Second pass.**

- **Transaction form.** Each operation shows one set of consequences and one summary. Cancel listing on an NFT returns it to the wallet by default, through the same use call that clears the listing. Keeping it in Market is a choice on that form, and review states which happens. An earlier Return NFT click opens the same form. Buttons say when to confirm in the wallet and link the sent transaction. The expiry checkbox became a dated line. Zero minimum and zero withdrawal still need confirmation.
- **Sell.** Wallet NFTs, listed NFTs and Actions share one page. `?tab=actions` puts held items first and `?tab=new` still opens New Action. Amounts quote automatically. A changed quote refuses to list and shows the new amounts.
- **New Action.** List now or Set up first is a visible choice. Argument errors name the field.
- **Account.** Balance replaces credit. Withdraw fields start filled in. Deposits, batch transfers and operator approvals sit under Advanced on Yours. They did not move to the transaction inspector because it cannot send.
- **Browse.** Per unit prices say each. Listed only replaces the sort option. Search keeps its query. Activity reads as sentences.
- **Shared links.** Pages have their own titles. Item pages and `/api/share/` images show name, price and artwork, read from the chain with a six second limit. Social sites cache previews, so a shared price can be stale. WebP, AVIF and video artwork falls back to the name and price.

Not done: listing active operator approvals on Yours needs approval events in the index.

Checks: web type check, style check and 62 web tests. The 20 private Sepolia fork checks passed across two runs at block 12,438,865. The first passed 18, failed one on a link that appeared twice, and stopped before the last when the Mac app restarted. After removing the duplicate link, both passed on desktop and mobile on a fresh fork. Share previews were read on the fork for an Action and an NFT, both unlisted, and a live Sepolia listing showed its price. All 22 read only checks passed against a Netlify preview of the production build on desktop and mobile. Ten first failed on old wording and passed after the tests were updated. The chain 31337 checks were updated but not run. No public transaction was sent.

Deploy to `ripe-market-sepolia` from a clean clone, not a git worktree. In a worktree the Netlify CLI skips `apps/web/netlify.toml` and uploads the source folder. That happened once on an unlinked preview address, which was deleted after about ten minutes. It held no credentials.

**Brief pass.** Measured against `docs/ui-brief.md`. The header is logo, search, Sell and the wallet. The wallet opens `/account`, which has copy and disconnect. Old `/yours` links still work. Activity and Test NFTs moved to the footer, and "Yours" is gone from the app. Home is one list with a Show menu for Listed, With offers, Everything and Collections, plus type and sort. The giant tabs and the Table and Grid switch are gone. Each choice keeps its own link. The account page is one inventory. A Show menu narrows it to listed items, offers made or offers received. Items that need the owner load first. History sits below the inventory. Deposits and the batch transfer and operator tools are separate panels at the bottom, not an Advanced menu. Old `?tab=` links land on the matching filter. Sorting only covers loaded pages.

Checks: type and style checks passed, and all 20 private Sepolia fork checks passed on desktop and mobile at block 12,438,865.

# Sepolia marketplace UI · December 31, 2026

The Sepolia-only UI revision keeps the Market 1.1.0 contracts and replaces the separate creation entry with Sell. Listings rank by the displayed purchase plus use cost. Existing versioned links and unversioned legacy receipt and Action lookups retain their network and release.

Verification on the client branch used the 1.1.0 Sepolia configuration in scripts/sepolia.mjs. Web unit tests passed (56), including three RPC tests rechecked after fixing immediate recovery when the only fallback loses its connection. Web and indexer TypeScript checks and the style check passed. The batched Playwright run covered 22 live read-only checks across desktop and mobile (18 passed initially, four passed on focused rerun after fixing the history checkbox and RPC retry). All 16 fork checks passed on Anvil at Sepolia block 12,438,865 with local Ponder. The suite verified a 0.01 ETH print sale credited the artist 0.0099 ETH including royalty, the remaining 0.0001 ETH went to Income. A 0.0006 ETH combined purchase and use credited the seller 0.0001 ETH and the chosen recipient 0.0005 ETH. No public wallet transactions. Browser checks use Chromium and mobile emulation.

**Before mainnet UI rollout**, deploy the revised Ponder API for the new portfolio filters, received counts, viewer balances and total price ordering. The live Sepolia site uses its own same-origin index. This revision does not approve a mainnet change.

# Status

## Ethereum 1.1.0 · December 31, 2026

The [mainnet indexer](https://market-indexer-mainnet.fly.dev/v1) runs Ponder with a dedicated database on the existing Market Postgres server. Mainnet browsing uses the persistent index and a shared read API. The header omits the mainnet label. Testnet and fork labels remain. A clean Postgres backfill reproduced seven 429s before pacing and zero after pacing. Both public read fallbacks returned the ten matching runtimes and 1% fee at the current head. PublicNode declined one historical batch, which dRPC served.

The [mainnet manifest](apps/web/data/mainnet.json) matches the finalized launch. The named Action delivered 0.00001 ETH to the deployer at block 26,750,628 and left an unclaimed receipt. [Production settings](NATIVE-INTEGRATION.md#ethereum-110) select the Fly indexer on `market.ripe.wtf`. Sepolia has a separate Netlify project.

The production build, 54 web tests and style checks passed. Desktop and mobile checks against Ethereum covered the fee rights, activity, named search, accounts, receipt and exhausted Action. No browser transaction was signed. Wallet connections use injected providers unless a WalletConnect project ID is configured. Holdings discovery falls back to recent transfers without an NFT API key.

## Ethereum 1.1.0 preparation · December 30, 2026

[Release and private checks](NATIVE-INTEGRATION.md#ethereum-110) are staged. No live addresses are configured. Public deployment and UI activation remain separate decisions.

On two private Ethereum forks at block 26,744,529, the receipt verifier matched seven deployment calls, ten runtimes, the 1% fee and the intended Income and Rate holder. Production web builds and local Ponder indexing passed. A read-only browser checked the 46-step history, versioned routes, old-version rejection, named search, fee roles, accounts and receipts. The initial version test expected a heading absent from the design. The corrected check found the Income row. The final build used the three-call trial as the first issuance. Mobile and desktop views showed a live Action, 0.00001 ETH credit eligible for delivery and a registered Action excluded from delivery. After execution, the UI showed zero credit, the full payout, an exhausted Action and an unclaimed receipt.

With `CANDIDATE_RUN=1`, 54 web tests, the style check, web build type checking and both indexer type checks passed. The legacy indexer suite initially lacked its submodule in the scratch export. Restoring the pinned local Git revision yielded 14 passes. Its optional separate chain-31337 index fixture was skipped. Fork integrations used real local chain data. The browser blocked external NFT metadata and ABI requests. Live wallet signing, the production holdings provider, finalized public receipts, Docker image and hosted services were not exercised. Docker was unavailable. The default container target remains Sepolia.

## Sepolia 1.1.0 · December 29, 2026

The [1.1.0 manifest](apps/web/public/docs/sepolia-1.1.0.json) selects the Market at block 12,438,600. [Client setup](NATIVE-INTEGRATION.md#market-110) is opt-in. Existing hosted services and the original deployment are unchanged. These checks cover the local client and indexer.

| Check | Result |
|---|---|
| Web, protocol and indexer typechecks, web style checks | Passed |
| Web and focused native protocol tests | 47 + 8 passed |
| Live read-only Sepolia in Chromium, desktop and phone | 10 checks passed across 1.1.0 and legacy discovery, including colliding receipt IDs, name fields, payable declarations, both fee roles and account filters |
| Private Anvil fork of Sepolia 12,438,865, desktop and phone | 10 checks passed. All ten runtimes matched. Browser transactions used disposable accounts. Role setup temporarily transferred the two units locally and returned them. |
| Custody and settlement | Canceling left the NFT with the Action until delivery. A 0.01 ETH sale credited 0.0099 ETH to the artist who sold it and 0.0001 ETH to Income. Another wallet triggered the exact seller payout. |
| Fee roles and claims | Rate moved from 1% to 0.25% and back. Income paid 0.00001 ETH. A consumable voucher paid 0.0001 ETH and burned its unit. An expired offer released 0.001 ETH and the wallet withdrew it. |

Results combine the batched runs and focused corrections. The public protocol canary is a separate release check. No browser transaction was submitted to public Sepolia. Wallet batching on a physical device and hosted web or indexer migration remain unverified.

## Sepolia V1 · December 18, 2026

[Marketplace](https://sepolia.market.ripe.wtf) · [Make a test NFT](https://sepolia.market.ripe.wtf/prints) · [Run locally](NATIVE-INTEGRATION.md) · [Production docs](https://market.ripe.wtf/docs)

Client `620bef6` on `codex/market-v1-frontend` includes published guides `556d6e4`. The contracts at `ec49f8f` remain frozen. Netlify project `ripe-market-sepolia` serves [deploy 6b256150a0a3aeed81666369](https://app.netlify.com/projects/ripe-market-sepolia/deploys/6b256150a0a3aeed81666369) from a manual production build. The production docs project still follows main. The Fly service `market-indexer-sepolia` uses its existing Postgres instance with a dedicated V1 schema. No public transactions were signed during this integration.

| Evidence | Result |
| --- | --- |
| `pnpm --filter @market/protocol --filter @market/indexer --filter @market/web run typecheck` and web `lint:styles` | Exit 0. Final web typecheck also exited 0 with the settlement assertions. |
| `node test-assets/generate.mjs --test` with MARKET_ROOT set to the existing Market checkout | Initial exit 1 on a reserved Foundry test name. Renamed it. Exit 0, three tests and compiled bytecode match. |
| Local and hosted Ponder, browser, and server reads | Exit 0. At hosted block 12,363,973 the index showed eight Actions, five trades, seven executions, six receipts, 80 events, and no orders. Payments credits and withdrawals each totaled 0.047 ETH. Two direct artist payments totaling 0.001 ETH complete the canary's 0.048 ETH before gas. The wallet route returned prints 2 and 4. |
| Chromium at 1440 and 390 pixels | Listings, wallet dialog, activity, Actions, CanaryPrint #2 Action, Sell, Test NFTs, and deployments opened locally and on the custom domain. No horizontal overflow. The initial test expected different wallet prompt text. A navigation hydration mismatch and a 2,000-block RPC limit failure were repaired. Local reads encountered transient HTTP 429s. Final custom-domain pass exited 0. |
| Private Anvil fork from Sepolia block 12,363,937, desktop Playwright | Fresh accounts deployed Market Prints, minted, approved, listed, and bought print #1. The Action took custody and delivered to the buyer. The 0.01 ETH purchase at block 12,363,942 used 380,879 gas at 1,000,048,854 wei per gas. Seller proceeds 0.0094 plus 0.0005 royalty credited 0.0099 ETH to one wallet. Income received 0.0001. The buyer claimed the receipt and the seller withdrew the full credit with gas reconciled. Purchase and continuation each exited 0. |
| `flyctl deploy` and `netlify deploy --filter @market/web --prod` | Both exited 0. HTTPS, redirect, CORS, readiness, deployed manifest, and advancing index verified. |

The first private fork used standard development addresses with delegated code. Safe mint correctly rejected a recipient that did not accept ERC721. Keep safe mint and use fresh accounts. The private fork used live discovery for historical data and direct fork reads for new orders and receipts. Public wallet signatures, mobile handoff, and atomic bundles remain outside this pass. Browser wallets can connect directly. WalletConnect needs a domain-authorized project ID. The hosted app uses bounded onchain holdings discovery without an NFT API credential.

Next user action is a wallet-signed test collection deployment or a listing of an existing Sepolia ERC721. No shared collection has been deployed by the application team.

## Native V1 marketplace · local implementation, December 17, 2026

Client base `ed2391a` on `codex/market-v1-frontend`. The commit introducing this section contains the tested migration. Core `ec49f8f68b8149fc113b81b290e99e89394b84d4` remains frozen. [Configuration and acceptance cases](NATIVE-INTEGRATION.md). Existing release IDs and live hosting settings are unchanged.

**Local evidence.** Private Anvil chain 31337, fresh canonical deployment (seven transactions, ten runtime checks), Ponder with isolated PGlite, Next development server, Chromium desktop and 390px mobile emulation. Wallet requests used unlocked local accounts. No external signing, production build, fork rehearsal or deployment. A pre-implementation inspector run does not qualify the signing UI.

| Check | Result |
| --- | --- |
| `pnpm --filter @market/protocol --filter @market/indexer --filter @market/web run typecheck` | Exit 0. Web typecheck and `pnpm --filter @market/web lint:styles` also exited 0 after repairs. |
| `pnpm --filter @market/protocol exec vitest run test/native.test.ts test/actions.test.ts test/native-abi.test.ts test/native-local.test.ts` | Exit 0, 13 passed, including compiled ABI and local lifecycle checks. |
| `pnpm --filter @market/indexer exec vitest run test/v1-local.test.ts` | Exit 0, indexed state matched the local fixture before UI writes. |
| `pnpm --filter @market/web exec playwright test e2e/native-preview.spec.ts e2e/v1-market.spec.ts --workers=1` | Initial exit 1, 8 passed and 4 failed. Both viewports needed the Offers navigation to finish before search and the paid test declaration to include `payable`. Focused run for those cases, changed inspector labels and the added royalty/pause/Income case exited 0, 10 passed. |
| `pnpm --filter @market/web exec playwright test e2e/v1-market.spec.ts --grep "Transfer permissions" --workers=1` | Initial exit 1, ambiguous operator locator. Both passed with the exact textbox locator, exit 0. **16 distinct browser cases across runs.** |

**Economic checks** · ETH before gas, with gas reconciled on seller and Income withdrawals. These numbers describe local browser checks, separate from the approved contract evidence.

| Outcome | Observed or bounded |
| --- | --- |
| V1-1 | At 1% plus 5% royalties, 1 and 2 ETH sales produced 0.94 and 1.88 seller credits, 0.15 royalty and 0.03 Income. The last buyer received #2 and claimed the receipt. |
| V1-2 | Two separately approved NFTs stayed in custody on cancellation. Retrieval returned each with zero sale proceeds. Paused delivery blocked combined settlement until unpaused. |
| V1-3 | At 1 ETH, 1% plus 2.5% gave 0.965 minimum. Raising royalties to 100% preserved the minimum and blocked the purchase. Restored royalty credited 0.965, 0.025 and 0.01. |
| V1-4 | A 3 ETH bid filled one unit at 1. Repricing two remaining units to 0.5 released 1 to credit. Cancellation released the other 1. A separate 0.8 → 0.6 edit released 0.2. |
| V1-5 | Expired unit transfer and later claim exercised in the local lifecycle and inspector. Expiry cannot recover arbitrary external assets. |
| V1-6 | Explicit 0.01 withdrawal reduced the reusable Action’s credit by exactly 0.01, paid the beneficiary and retained one unit. The approved competing-withdrawal scenario remains contract evidence. |
| V1-7, V1-8 | Application-specific reservation reconciliation and Collect rebate behavior remain contract evidence. These are not generic marketplace guarantees. |
| V1-9 | A paid use consumed one unit and credited 0.01 to its beneficiary. Batch transfers out and individual transfers back restored the original balances. Operator permission returned to false. A separate 0.02 deposit and withdrawal restored the initial credit. |

**Implementation review.** Independent review prompted explicit withdrawal amounts for Payments Actions, a stable Action link from NFT discovery, distinct escrow and gross labels and separate observation blocks. Its follow-up found no outstanding priority mismatch in that scope. This is a client integration check, not a security audit.

**Next action.** Before enabling V1 for public signing, verify the approved deployment and indexer configuration and exercise the intended wallets on the release build. Atomic wallet bundles, real device wallet handoff, externally hosted NFT metadata and production service operation are outside this evidence. The tested multi-listing path used separate approvals and helper calls. A wallet can still have an active approval after a failed listing.

## Earlier release scores-v1 on Sepolia, 2026-12-07

Protocol `a8d925b` (D516 listings with D517 to D524) is release `scores-v1`, deployed on Sepolia from block 12,291,944 (Market `0x899bD447D8f1f4768100fFE80B565141bbf39809`) and exercised there by 61 real transactions (protocol `docs/DEPLOYMENT.md`). `deployments/scores-sepolia.json` records its seven addresses and runtime code hashes; the web app, indexer and devchain now operate `scores-v1`. `sales-v1` is historical: its Sepolia contracts run the D516 ABI, which this client no longer has. `deployments/scores-local.json` is `sales-local.json` relabelled; the devchain replaces its addresses and hashes at start.

| Check | Command | Result |
| --- | --- | --- |
| Manifest against Sepolia | `verifyDeployment(deploymentFor(11155111, "scores-v1"))` over `https://sepolia.gateway.tenderly.co` | every code hash and relationship matches |
| Typecheck | `pnpm -r typecheck` | exit 0 |
| Unit tests | `vitest run` in `packages/protocol` and `apps/web` (e2e excluded) | 35 and 37 passed |

Not run: the indexer test and e2e (they start their own local chain); the web app or indexer against Sepolia. Hosting must set `NEXT_PUBLIC_MARKET_RELEASE=scores-v1`, and the indexer `PONDER_RELEASE_ID=scores-v1` with a new `DATABASE_SCHEMA`; public Sepolia otherwise stays on `legacy-v1`.

## Listings sell their order's Actions token (sales-v1, D516), 2026-12-01

Protocol submodule pinned to `4192432` (ripe0x/market#23, `claude/actions-token-sales`, not merged). New release `sales-v1`: local manifest deployed by the devchain through `Deploy.s.sol`; Sepolia manifest is an undeployed candidate (CREATE2 addresses; FeeConfig, FillVerifier and ActionsMetadata reuse the deployed ones). `owned-v1` stays loadable as evidence; this client cannot operate it. Fixed-price purchases and acquire-and-execute are removed (pages, flows, e2e specs).

- Buy on a token page buys the listing and claims the NFT in one execution; "Buy the listing's Actions token only" leaves the NFT in the order. The owner of a listing's Actions token sees Claim, a price field (`setAsk`, royalty limit = the collection's current rate) and Stop selling. Displayed prices follow the asking price. Positions offers Claim / Take back / Recover per status; activity and token history label Actions-token sales and claims.
- Indexer: tracks each sale's asking price (initial = config, bound to the owner named at activation; `AskSet`, `AskCanceled`), statuses `not_for_sale`, `claimed`, and `executed` for completed reserved actions; fills carry `delivered`; listings and floor count only sales with an active asking price.
- Verified on a local Anvil chain (seeded), indexer `ponder start` and a production web build: protocol package `vitest run test/codecs.test.ts test/errors.test.ts` 22 passed; web `vitest run lib/orderDisplay.test.ts` 2 passed; indexer `vitest run test/indexer.test.ts` 13 passed; Playwright desktop 18 passed (actions-token, buy, manage, recover-expired, errors, accept, offer, create, bulk-list, batch, reserved), mobile 9 passed (actions-token, buy, manage, recover-expired). The new e2e spec checks seller proceeds to the wei (price minus 1% fee minus the collection royalty) for a token-only buy and for a resale.
- Not run: `CANDIDATE_RUN=1` whole suites; Sepolia (sales-v1 is not deployed). A token-only buy counts toward the NFT's last sale price and collection volume (it is a real sale of the order holding it); revisit if stats should exclude it.

## owned-v1 deployed on Sepolia, 2026-12-01

Deployed by the owner from protocol `main` at `af33093` (merge of ripe0x/market#21; same tree as the pinned `208d9d5`), signer `ripe0x` (`0xCB43…17F9`). Market block 12250743; core transactions in blocks 12250742–12250750, Artwork in 12250819. `deployments/owned-sepolia.json` is now `status: "deployed"`, `startBlock: "12250743"`, with `artwork` `0x4B5f…7a36`.

- Readback from chain: every address holds code, and all nine runtime code hashes match the manifest; Market, Actions, Order implementation, action, AcquireAndExecute and renderer relationships match. ActionsMetadata renderer is set, admin `0xCB43…17F9`, not frozen. FeeConfig (reused from D513): 100 bps to `0xD4ba…7e72`.
- Not yet run: the owned-v1 indexer and web app against Sepolia, and any public walkthrough. Public Sepolia still defaults to `legacy-v1`; select `NEXT_PUBLIC_MARKET_RELEASE=owned-v1`.

## Owned orders (owned-v1, D514 and D515), 2026-12-01

Protocol submodule pinned to `208d9d5` (ripe0x/market#21, `claude/owned-orders-impl`). New release `owned-v1`: local manifest deployed by the devchain; Sepolia deployed later the same day (above). `actions-v1` manifests stay as evidence of the 2026-11-28 Sepolia deployment; this client cannot operate them.

- Protocol package: codecs for the fixed-size `SaleConfig`/`BidConfig`, `create(spec, value, owner)`/`createMany`, `approveToken`; no salt, prediction, activate, surrender or deposit. `readOrder` returns `owner` and `residual`.
- Indexer: owner tracked from Actions `Transfer` (burn keeps the ending owner), `ownerExecutes`, derived payee, no Pending statuses, positions `{listings, offers, purchases}`.
- Web: one approval then one create for listings (single and bulk, EIP-5792 batch kept), covered purchases and reserved actions; owner-gated cancel and execution; Rights renamed Purchases (`/purchases`, `/purchases/new`, `/purchases/[account]`). `NEXT_DIST_DIR` lets a test build sit beside a served one.

Run at this pin:
- `pnpm -r typecheck`: protocol, indexer and web pass.
- Per package: protocol 34/34, indexer 13/13 (real Anvil, devchain and Ponder), web 2/2.
- `pnpm --filter @market/protocol rehearse:actions`: 28 signed local transactions, 5 flows, 2 reverts; sale proceeds 0.94 ETH to the order owner, covered execution 0.4875 ETH credited to the issuer, reserved surplus 0.05 ETH to the order owner. Evidence `packages/protocol/evidence/owned-local.json`.
- Playwright, desktop and mobile, fresh `dev:chain` (8645), fresh `ponder start` schema (42169), `next build` in `.next-e2e` served on 3400: first full run 36/40. Both `reserved.spec.ts` failures were the runner omitting `NEXT_PUBLIC_ARTWORK` (as in the 2026-11-19 run); both `recover-expired.spec.ts` failures were the spec simulating `create` before approving the token. After fixing the runner and the spec, those two specs passed 4/4 on a fresh stack; the other 36 ran on the first build.

Not run: the protocol's ActionsMetadata renderer is not set on the local devchain (its admin is not the devchain signer), so token cards were not checked in the app; `apps/indexer/evidence/indexer-api.json` is stale (regenerate with `apps/indexer/scripts/capture-api.ts`); no Sepolia deployment of owned-v1; real-wallet runs.


## Unified Actions candidate (actions-v1): frozen protocol pin and full client verification, 2026-11-19

Protocol submodule pinned to `9f50355aef855241654eb3e8c6ae808a0e38c64f` (ripe0x/market `claude/unified-actions`, draft PR #18). Its production contracts are byte-identical to `152bf41`; regeneration (`pnpm build:contracts && pnpm --filter @market/protocol gen`) changed only `protocolCommit` in both manifests, no ABI or code hash. The nine Sepolia CREATE2 addresses in `deployments/actions-sepolia.json` match the protocol's `docs/DEPLOYMENT.md`. Undeployed local candidate; public Sepolia still defaults to `legacy-v1`.

Run at this pin:
- `pnpm typecheck`: protocol, indexer and web pass.
- `CANDIDATE_RUN=1 pnpm test`: protocol 32/32, indexer 13/13, web 2/2.
- `pnpm --filter @market/protocol rehearse:actions`: exit 0, 36 signed local transactions, 5 flows, 2 genuine reverts. Evidence `packages/protocol/evidence/actions-local.json`.
- Playwright, desktop and mobile, on a fresh `dev:chain` (port 8745), fresh `ponder start` schema (42269) and a production `next build` served with `next start` (3200): **32/32**. The first full run gave 30/32; both failures were `reserved.spec.ts` because the build lacked `NEXT_PUBLIC_ARTWORK` (a setup omission, documented in `apps/web/.env.example`). After rebuilding with the local Artwork address, `reserved.spec.ts` passed 2/2. The other 30 specs ran on the first build, which differs only by that variable.
- New specs: `acquire.spec.ts` (atomic buy-and-execute of a listed Actions token to an explicit recipient; listing discovered on chain; asserts delivery, Completed state and burned token) and `reserved.spec.ts` (Artwork palette then renderer change through `/reserved`, asserts on-chain values and no horizontal overflow).

Payment code review (2026-11-20): read `exerciseSteps`, `discoverAcquire`, `acquireParams`, `acquireSteps`, `RightsView` buy-and-exercise and `coveredSpec`/`exerciseCovered`/`acquireAndExecute` builders against `CoveredNFTPurchase` and `AcquireAndExecute`. One defect fixed: the buy-and-exercise panel labelled the covered right's exercise `proceedsTo` as "Premium recipient"; the premium actually goes to the resale listing's own `SaleTerms.proceedsTo`. Discovery now returns both and the panel shows both. `acquire.spec.ts` now lists with a distinct premium payee, asserts the UI shows it and that it received exactly 0.198 ETH (0.2 premium less the 1% local fee). `acquire.spec.ts` + `covered.spec.ts`: 8/8 desktop and mobile. The new assertion was not run against the pre-fix build. No other discrepancy found.

Not verified:
- No real wallet extension; signing is simulated with local disposable keys.
- No public deployment, Sepolia indexing or hosted build.
- Earlier sections below describe intermediate slices at pin `152bf41`; their "not done" lists are superseded by this section.

## Unified Actions candidate (actions-v1) — protocol-package foundation, 2026-11-19

Branch `claude/unified-actions`. Protocol submodule re-pinned to the unified Order/Action model at `152bf41532a6f7f57539aa2819511ae7103521e7` (ripe0x/market `claude/unified-actions`). This is an **undeployed local candidate**. The legacy `legacy-v1` and historical `rights-v1` manifests are untouched; the new release has its own id `actions-v1` and manifests `deployments/actions-local.json` (local, deployed) and `deployments/actions-sepolia.json` (Sepolia, candidate, `startBlock: null`, deterministic CREATE2 addresses, not deployed). Public Sepolia still defaults to `legacy-v1`. ABI, codehash and manifest generation are reproducible from the pinned submodule: `pnpm build:contracts && pnpm --filter @market/protocol gen`.

**Done and verified (protocol package `packages/protocol`):**
- `scripts/gen-abis.ts` regenerated for the new contract set (Market, Order, Actions, ExchangeAction, CoveredNFTPurchase, ReservedAction, FeeConfig, AcquireAndExecute, FillVerifier, Artwork target, ERC721 errors).
- Codecs (`src/config.ts`): `OrderSpec`, ExchangeAction `Config`/`SaleTerms`/`BidTerms`, covered and reserved configs, sale/bid/covered/reserved execution inputs. `Schedule` and `Quote` are ABI-derived (drift-proof); the action configs travel as `bytes`, so their struct shapes are hand-written and checked on chain by the rehearsal.
- Pricing/split (`src/split.ts`): royalty capped at `price - fee`; sale `maxRoyaltyBps` checked against the **capped** royalty (ExchangeAction `_quote`, confirmed by the lead).
- Reads (`src/orders.ts`): `readOrder` authenticates provenance against `Market.isOrder`, reads `config()` on chain, and requires `actionCodehash` to equal the hash of the action's deployed code; `verifyDeployment` checks the new wiring; `quoteExchange`, `predictOrderAddress`, `isExpiredAt(deadline, now)` for the deadline boundary.
- Call builders + presets (`src/tx.ts`): create/createAndActivate/activate/execute(sale,bid)/exercise covered/execute reserved/cancel/surrender/finalizeExpiry/release/withdrawSurplus/releaseCredit/withdrawCredit/bid funding/action transfer/acquireAndExecute/artwork reserve, with trust-boundary validation (contradictory token selection, invalid window, empty operation, `minActionTimeLeft` 0 for ordinary bids). Incoming bid approval targets **ExchangeAction**, never the order.
- Error decoding/copy (`src/errors.ts`) for the new custom errors; sale/bid/covered/reserved contexts.
- `src/api.ts` redefines the indexer↔client contract for the unified model (sets the shape the indexer rewrite targets).

**Verification run (local, this candidate):**
- `pnpm --filter @market/protocol typecheck`: pass. Unit suite (`test/codecs|split|schedule|errors`): **32/32**. (No chain, no mocks — pure codec/pricing/error logic.)
- Signed local Anvil rehearsal `pnpm --filter @market/protocol rehearse:actions` at pin `152bf41`: **36 signed transactions across 5 flows and 2 genuine on-chain reverts**, all absolute-amount assertions held. Evidence: `packages/protocol/evidence/actions-local.json`. Measured results: sale fee 0.01 / royalty 0.05 / proceeds 0.94 with 0.2 refunded; bid fee 0.005 / royalty 0.0125 / proceeds 0.4825; covered+acquire premium (fee 0.002, proceeds 0.198) and execution credited (royalty 0.0125, proceeds 0.4875, withdrawn); artwork reserved surplus credit 0.05; recovery 0.5 ETH via cancel+withdrawSurplus and NFT via surrender+release. Reverts: `ERC721InsufficientApproval` (approval must target ExchangeAction) and `AboveMaxPrice`, both actual reverted transactions. Example prices and 1%/5%/2.5% rates are local test conditions, not launch settings.

**NOT done in this slice (explicit lost/untested coverage):**
- **Indexer (`apps/indexer`) is not migrated.** It still indexes the old `fill`/handler/Rights model and will not compile or run against the new package. No new-model event handlers, schema, or REST API yet.
- **Web app (`apps/web`) is not migrated.** All UI (creation, activation, sale, bid, resale, execution, surrender, expiry, credit/collateral recovery, artwork example, atomic covered purchase), the Playwright e2e suite, and the production build still target the old model and will fail to typecheck/build against the new package.
- Because of the above, **workspace-wide `pnpm -r typecheck` and the web/indexer builds currently fail.** This commit is a clearly-labelled checkpoint of a verified package foundation, not a release-ready state.
- No real wallet-extension verification was done (not possible here); only simulated local signing with disposable keys.
- `devchain/seed.ts` was rewritten for the new model (compiles, used by `pnpm dev:chain`) but its downstream consumers (indexer, e2e) are not migrated, so it is not exercised end to end.

Nothing was deployed, broadcast, or pushed. No secrets written. The lead will provide the final protocol pin at freeze; regeneration is reproducible from the submodule.

---

## Indexer fix: apply sale maxRoyaltyBps in the poll, 2026-11-19

`ExchangeAction.quote()` is advisory and does not apply a sale's `maxRoyaltyBps`, so a listing whose capped royalty exceeds its limit was served as `live` with `quoteError` null (a buy would revert). The head poll now, for a live sale, compares the quote's royalty (already `min(ERC2981, price - fee)`) against `mulDiv(price, maxRoyaltyBps, 10000)` and sets `quoteError = RoyaltyAboveLimit` when it exceeds, so the sale shows `blocked` and is excluded from live listings. Seeded a `maxRoyaltyBps=0` driftlines (5% royalty) listing additively; indexer test now **13/13** (asserts the blocked status + exclusion). `apps/indexer` only.

## Seed/indexer gap-closing + build reproducibility fix (actions-v1), 2026-11-19

Additive follow-up to the indexer slice (protocol stays pinned `152bf41`; the lead froze the protocol at `9f50355`, production byte-identical, and re-pins after both client agents finish).

- **Seed (`devchain/seed.ts`), additive only** (existing seeded orders/addresses untouched): adds a Holder covered-purchase right, its Actions-token resale listing (0.2 ETH premium), bought and exercised by the buyer for its separate 0.5 ETH execution price; and a reserved Artwork palette change (issued + executed). New mints/orders only.
- **Indexer test** extended to **12/12**: covered right indexed + exercised with credits (royalty 0.0125 + proceeds 0.4875 = 0.5 ETH); the Actions-token **premium fill is a separate fill on the Actions collection, distinct from the execution price** on the underlying collection; reserved action indexed with an `action_performed` event and a 0.05 ETH surplus credit; and a **provenance test**: a foreign ERC-1167 clone of the Order implementation deployed outside Market is never indexed (`isOrder` false, `/api/orders/:clone` 404, absent from listings). Added a `reserved` → `exercised` status case. Evidence refreshed in `apps/indexer/evidence/indexer-api.json` (now includes the covered right + account and the reserved account).
- **Build reproducibility fix:** `forge build --ast` changes the embedded metadata and therefore the deployed bytecode / CREATE2 addresses, so it must never be the deployment build. `build:contracts` is reverted to plain `forge build`; `scripts/gen-abis.ts` now builds `--ast` into a throwaway out dir purely to extract the config/terms struct ASTs, leaving the canonical `out/` untouched. The generated `configStructs.gen.ts` is byte-identical to before. The `actions-v1` manifest codehashes were regenerated from the canonical build (the earlier committed values predated the local lib resolution); `verifyDeployment` (live code vs manifest) passes in the indexer test, and the codehash is stable across regenerations.

**Reproducibility note for the final re-pin:** manifest codehashes and CREATE2 addresses come from Foundry's metadata-ipfs build and depend on the exact resolved library bytes; this worktree's nested libs were copied locally (no network). At the lead's re-pin to `9f50355`, regenerate authoritatively with `git submodule update --init --recursive` then `pnpm build:contracts && pnpm --filter @market/protocol gen`.

## Indexer migration + config drift guard (actions-v1), 2026-11-19

Branch `claude/unified-actions`, protocol pin `152bf41`. Continues the foundation slice; `apps/web` is being migrated concurrently by another agent (not touched here).

**Indexer (`apps/indexer`) migrated to the unified Order/Action model, verified:**
- `ponder.config.ts` indexes Market.Created (factory source for Order), Order lifecycle (Activated/Executed/Canceled/Surrendered/Expired/Released/Credited/CreditWithdrawn/SurplusWithdrawn), Actions.Transfer (Holder-order ownership), ExchangeAction.Exchanged, CoveredNFTPurchase.Purchased, ReservedAction.ActionPerformed. `ponder.schema.ts` redesigned (order/fill/collection/token/meta/credit/account_event). `src/index.ts` decodes known action configs on Created and records settlements and credits. `src/api/index.ts` serves the `api.ts` shapes.
- **Effective liveness** uses the EXCLUSIVE deadline at query time: `now >= deadline` is `expired` even with no `finalizeExpiry` event indexed (verified by a test that queries a still-Live order past its deadline).
- All index-sourced addresses are documented as **unauthenticated hints**; clients must verify via `readOrder` (Market.isOrder + actionCodehash vs deployed code).
- **Legacy handling:** the new build serves only `actions-v1`; `src/deployment.ts` refuses `legacy-v1`/`rights-v1` (their old ABIs were removed from `@market/protocol`), directing them to their own historical indexer at the old commit. New ABIs are never pointed at legacy addresses.
- Verification: `apps/indexer` typecheck clean; `vitest run test/indexer.test.ts` = **8/8** against a real Anvil + Ponder + REST round trip (status/actions-v1, live vs sold vs awaiting-NFT, SQL priceNow parity with the contract, effective-deadline expiry, collection offers, positions, fill split). Live API responses captured in `apps/indexer/evidence/indexer-api.json` via `apps/indexer/scripts/capture-api.ts`.

**Config struct drift guard (task 2), verified:** `scripts/gen-abis.ts` now derives the ExchangeAction/CoveredNFTPurchase/ReservedAction config, terms and schedule ABI params from the compiler AST (`forge build --ast`) into `src/configStructs.gen.ts`, which `src/config.ts` consumes. A protocol struct change now changes the generated params and breaks `config.ts`'s typecheck instead of drifting silently (the old "configs are opaque bytes so they can't be ABI-derived" gap). `config.ts`'s public exports are unchanged (the concurrent web migration is unaffected). `build:contracts` now passes `--ast`. Protocol package typecheck clean; 32/32 unit tests (incl. the schedule-vs-config drift assertion).

**Lost / not done this slice:** the old indexer's rogue-clone-rejection and reorg tests were not reproduced (the new suite covers provenance via the factory source and the deployment-identity `setup` check, and statuses/parity/positions, but not a fabricated-event rejection or a reorg). Artwork reservation-target events are not indexed (Artwork is an example target, not in the manifest); the ReservedAction.ActionPerformed core event is. `apps/web` is mid-migration by another agent; workspace-wide build still depends on it.


## Web app migration to unified Order/Action (actions-v1), 2026-11-19

Branch `claude/unified-actions`, protocol pin `152bf41`. The Next.js client (`apps/web`) migrated off
the removed fill/handler/Rights model onto the unified Order/Action protocol. Scope: `apps/web`
(plus `apps/web/e2e` and `docs/screenshots`). Builds on the migrated `apps/indexer` (`b927205`) and
`packages/protocol` (actions-v1). **Wallet support is simulated locally** (an injected EIP-1193
provider forwarding to Anvil's unlocked accounts); no real wallet extension (MetaMask/Coinbase) was
tested.

### What changed
- Release guard `IS_ACTIONS` (`lib/deployment.ts`): discriminated by `exchange` (present only in
  actions-v1). Legacy/rights manifests lack the new contracts, so every unified-model read, builder
  and UI guards on it; a legacy selection never reaches new-model code.
- Unified flows library (`data/flows.ts`): creation+activation (sale/covered escrow create → deposit
  → activate, resumable + atomic-batch-collapsible; bid funded `createAndActivate`), sale listing
  (fixed/declining/increasing schedules), bid (funding + `topUp` replenishment), Actions-token resale
  and direct transfer, execution (buy; bid accept with approval to **ExchangeAction**, never the
  order — A1; covered exercise with explicit NFT recipient; reserved execution), surrender, expiry
  finalization, credit release/withdraw, surplus withdrawal, authenticated collateral `release`, and
  the atomic covered purchase (`acquireSteps`). Every step re-authenticates via `readOrder`
  (Market.isOrder + onchain `config()` + action codehash) and checks eligibility against chain block
  time with the exclusive `now >= deadline` boundary, never the indexer.
- Independent eligibility (owner spec): a royalty-over-limit sale is detected in `TokenDetailView`
  from the **on-chain** royalty vs the order's committed limit, so Buy is withheld even when the
  indexer still reports the order `live` (the migrated indexer does not flag royalty-blocked sales —
  see Things that don't make sense).
- Covered purchase rights reworked as covered orders (`RightsView`/`RightDetailView`/`IssueRightView`
  + `CoveredSection`); premium / exercise price / deadline / backing / recipients shown separately;
  no "option" wording.
- Mobile (375px): uint160-size Actions token ids middle-truncated in token cells (`shortId`) with a
  `TokenCell` clip safety net; `Hero`/`Toolbar` wrap and `StatBlock` scrolls on narrow screens. The
  e2e mobile run and the screenshot pass assert zero horizontal overflow at 375px.
- Display/listing helpers on the new `ApiOrder` (issuer/holder, maxExecutions/executions, deadline,
  closedAt); schedule carries price only.
- e2e migrated to the unified model + migrated indexer; six obsolete separate-Rights specs replaced
  by `covered.spec.ts` (issue → exercise → credit release, surrender + recover, finalize + recover).

### Verification (commands, exit status, result)
| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `cd apps/web && pnpm typecheck` | exit 0, 0 errors |
| Unit | `cd apps/web && npx vitest run lib/orderDisplay.test.ts` | exit 0, 1 passed (price-direction wording) |
| Build | `pnpm --filter @market/web build` | exit 0, compiled + TypeScript + 13 routes generated |
| E2E desktop+mobile | `cd apps/web && npx playwright test` (stack: `pnpm dev:chain`; indexer `ponder dev --port 42169 PONDER_RELEASE_ID=actions-v1`; `pnpm dev`) | exit 0, **28/28 passed** (14 flows x desktop 1440 + mobile 390; covered issue/exercise/credit, surrender, finalize; buy, accept, batch, create, offer, manage; all mobile pages 0 horizontal overflow at 375px) |

Screenshots (desktop 1440 + mobile 375) in `docs/screenshots/{desktop,mobile}-*`: listings,
collections, collection, token-detail, make-offer, sell, positions, rights, issue-right. (The older
`docs/screenshots/*-{desktop,mobile}.png` files are from the removed Rights UI and are superseded.)

### Lost / untested coverage
- AcquireAndExecute (atomic buy-and-exercise of a listed Actions token): flow builder exists
  (`acquireSteps`) but has no UI entry — it needs an indexer lookup of the resale listing's address +
  activation-terms hash, which the indexer does not yet expose. Documented TODO in `RightDetailView`.
  The Actions-token resale itself is exercised by the ordinary sale/buy flow.
- Reserved action + Artwork example: `executeReservedSteps` / `reservedSpec` / `artworkReserve`
  builders exist and are exercise-ready, but no dedicated screen or e2e was built this slice.
- Credit list in `RightDetailView` is driven by release-by-address + withdraw-your-own, not an
  enumerated beneficiaries list (no indexer `/api/accounts/:account` credits endpoint yet).
- Dropped from the old Rights specs (removed contract / generic flow mechanics): canonical
  separate-Rights-collection scenarios, atomic-wallet issuance + staged resume/cancel, manual
  encoded-config recovery, credit-withdraw to an alternate recipient, mid-form competing-transfer
  re-check, zero-price exercise. See `e2e/covered.spec.ts` header.

### Limitations
- No real wallet extension tested; wallet is a local injected provider over Anvil.
- Alchemy NFT API path untested (no key); the chain fallback for metadata/holdings is what ran.
- e2e ran against the just-migrated indexer (`b927205`), itself an unverified candidate.
- No human audit; the protocol itself is unaudited.

### Things that don't make sense
- **The migrated indexer does not flag royalty-blocked sales.** `ExchangeAction.quote()` is advisory
  and does not enforce `maxRoyaltyBps`, so a sale whose royalty exceeds the seller's limit is indexed
  `live` with `quoteError = null` (observed: seeded `maxRoyaltyBps=0` listings report `live`). The
  client now computes this itself from the on-chain royalty, but the indexer status is misleading;
  the indexer should compare the quote's capped royalty against the order's `maxRoyaltyBps` (apps/indexer).
- **`totalCredits` is per-beneficiary, not per-order.** Covered exercise credits BOTH the proceeds
  (to the issuer) and the royalty (to the collection's receiver), so releasing one beneficiary's
  credit does not zero `totalCredits`. An initial e2e assertion assumed a single credit; corrected to
  assert the released beneficiary's own credit clears.
- **Three read-only pages overflowed at 375px before this slice** (uint160 Actions ids in token
  cells, the collections period toggle, the collection StatBlock). Fixed here, but it means the prior
  mobile-overflow guarantees did not cover the collections/collection stats pages or Actions-token ids.
- **AcquireAndExecute can't be driven from the UI** until the indexer exposes the resale listing for
  an Actions token (address + activation-terms hash). The builder is ready; the discovery is missing.

### Follow-up: lead-review fixes (actions-v1 web), 2026-11-19 — commit `e21b688`

Three safety/correctness notes from the protocol/lead review, applied to `apps/web` only:
- **Reserved-action front-running.** A target's reservation record is permanent per executor address,
  so a third party can front-run `reserve(predictedOrder, …)` and poison that order address (no funds
  lost; address unusable). `data/flows.ts` now has `reservedIssuanceSteps` ordered create → reserve →
  activate with a **fresh per-order salt** (caller passes `randomSalt()`): the staged path reserves the
  *real deployed* order address (never a predicted one); an EIP-5792 batch reserves the predicted
  address atomically (no gap to front-run — the txflow engine batches when the wallet supports it); a
  poisoned address reverts at activation and the fix is to retry with a new salt.
- **Actions-token sale release.** When cancelling a sale of an Actions token whose underlying order is
  no longer live, `release` reverts `ActionNotLive` by design. `cancelSteps` now detects this (the
  listed Actions-token id is its underlying order address) and skips the release step with a plain
  explanation that nothing can be returned; `cancel` still runs.
- **Actions ERC721 kept out of ordinary browse/search.** The indexer lists the Actions collection in
  `/api/collections`; `isActionsCollection` (lib/deployment) now filters it from `CollectionsView`,
  `CollectionMenu` and `SearchField`, so it is never presented as an ordinary collection and its stats
  are not aggregated. Its tokens are reached through their own action/resale views.

Verification of this commit: `cd apps/web && pnpm typecheck` → **exit 0, 0 errors**; `pnpm --filter
@market/web build` → **exit 0**; `npx vitest run apps/web/lib/orderDisplay.test.ts` → **exit 0, 1
passed**. No existing e2e spec exercises the three changed branches (Actions-collection browse,
Actions-token-sale cancel, reserved issuance — see below), so the integrated 28/28 run above still
covers their preserved behaviour; these specific deltas are **not** themselves covered by e2e.

Untested / known gaps from this follow-up:
- `reservedIssuanceSteps` has no dedicated screen yet (no Artwork/reserved-action UI this slice), so
  the front-run mitigation is verified by construction and typecheck, not by a live run.
- The Actions-token-sale `ActionNotLive` release skip is not seeded in e2e (no seeded dead-underlying
  Actions resale), so it is verified by code inspection + typecheck, not a live revert.


## Focused improvements candidate, 2026-11-18

Verified implementation: `578e1b163ac1f458b7a6547ed9b90125da0800f1`; final protocol/submodule and artifact source: `c211808cf3dd6ed36f41e92d885e6f866a4b9436`. The complete protocol pin and repeated signed rehearsal are committed in `1d37cd8`; `4c86a5a` records the initial artifact generation. This supersedes the rights metadata-only candidate described in the historical status below. Current rights Market candidate is `0x5796242872BCAA3Fb0e16a4388c70f2e80aB966c`; Sepolia remains candidate/startBlock null. Legacy deployment and production selection remain unchanged.

Implemented independent listing/right acquisition eligibility, exact selected-right sale binding, Positions close-only cleanup for expired/burned entitlements, refreshed staged checks, canonical burn-source escrow history, and authenticated manual terminal collateral recovery during discovery outages. Activation-only policy remains separate from core terminal residual authority. Issuance also accepts a valid zero exercise price, preserving the approved protocol economics.

Fresh validation: protocol package 34/34, indexer 12/12, web unit 2/2, workspace typechecks and frozen production web build passed. Protocol local 245/245; both deep invariant campaigns 1,000 × 128 calls with unexpected reverts failing, zero reverts; fork suites 14 nft + 2 rights + 7 historical Sepolia passed after repairing the intentionally changed verifier metadata expectation. Focused immutable AI source review found and verified the scoped authority/association repairs and reported no remaining actionable finding. It did not independently rerun tests and is not an audit.

The repeated signed isolated local rehearsal at final protocol pin c211808 completed 56 transactions: 55 successes and one deliberate genuine atomic rollback. Receipts, gas, source pin and authoritative reads are in packages/protocol/evidence/rights-local.json. Primary/resale premiums are separate from the exact 1 eth exercise, with 0.95/0.05 eth actual beneficiary payments. Listing expiry/live token return and right expiry/close-only/finalization/manual-config recovery after burn both passed.

**52 distinct browser cases passed** at desktop 1440 × 900 and mobile 390 × 844, across the frozen campaign and affected repair/completion runs. The initial full command stopped with 30 passes, one mobile form-overflow failure and 21 unrun cases. A layout retry passed the next two mobile cases, then exposed the same overflow in Positions before any send. After repairs, all remaining 20 mobile cases passed (8.9 minutes), and six affected desktop Positions cases passed again (1.5 minutes). Earlier affected four-case desktop and three-case desktop runs also passed. No single all-green 52-case command is claimed. Screenshots in docs/screenshots show real loaded states, verified recovery destinations, separated expiry reasons and usable controls. Details, retained initial failures, exact commands and limitations are in [the verification record](docs/verification/2026-11-18-improvements.md).

Read-only Tenderly Sepolia identity check at block 12,163,460 returned no legacy runtime/relationship mismatches and no code for the new candidate Market. No public transaction, production infrastructure change, merge or package publication occurred. Real wallet extension smoke and public release steps remain pending authorization and environment support.

Historical milestone updated 2026-11-17, branch `codex/covered-rights`. Plan: [PLAN.md](PLAN.md). Decisions: [DECISIONS.md](DECISIONS.md). Release steps: [DEPLOYMENT.md](DEPLOYMENT.md).

## Rights client candidate

The client pins protocol `484223e81e6e68fd63531897ee7227aa20f8b91e`, including generic `Rights.tokenURI` metadata and exact deadline/execution fields (protocol D412–D413). `deployments/rights-local.json` identifies the local build. `deployments/rights-sepolia.json` is **candidate**, `startBlock: null`; its calculated addresses have **not** been deployed on Sepolia. `deployments/legacy-sepolia.json` preserves the verified order-only release at block 12,150,229. Public Sepolia still defaults to `legacy-v1`; rights indexing refuses the undeployed candidate.

| Candidate evidence | Observed result | Limit |
| --- | --- | --- |
| Protocol source suites | `CANDIDATE_RUN=1 forge test --no-match-path 'test/fork/*' --summary`: 223 passed in 27 suites; `MAINNET_RPC_URL=https://mainnet.gateway.tenderly.co SEPOLIA_RPC_URL=https://sepolia.gateway.tenderly.co forge test --match-path 'test/fork/*' --summary`: 23 passed in 3 fork suites. Both local invariant drivers ran 128 × 64 calls, zero reverts. | Captured in `/tmp/market_metadata_candidate_local.log` and `/tmp/market_metadata_candidate_forks.log` at pinned protocol source; fork tests do not put rights code on public Sepolia. |
| Protocol package | `pnpm --filter @market/protocol test`: 32 passed across four files, including 14 rights cases and a fresh-cache seven-day right after 16,001 actual blocks. | Package tests are distinct from browser and live-wallet paths. |
| Signed local RPC rehearsal | `pnpm --filter @market/protocol rehearse:rights`: 47 signed Anvil transactions on chain 31337, 46 successes and one deliberately reverted AtomicWallet activation. All receipts and readbacks are in `packages/protocol/evidence/rights-local.json`; protocol commit and deployment identity match the local manifest. | No public broadcast. Receipt gas prices are nonzero; a local transaction is not a Sepolia transaction. |
| Economic paths in that rehearsal | Primary 0.2 ETH premium pays 0.198 ETH seller and 0.002 ETH fee; secondary 0.3 ETH premium pays 0.297 ETH new seller and 0.003 ETH fee. Separate 1 ETH exercise pays 0.95 ETH proceeds and 0.05 ETH committed royalty through credits; canceled listing leaves right active; expiry and surrender recover only committed collateral. Failed atomic issuance leaves neither right nor deposit. | Example prices and 1%/5% rates are local test conditions, not launch settings or profit claims. |

The complete 36-case browser suite passed at desktop 1440 × 900 and mobile 390 × 844 (`CANDIDATE_RUN=1 E2E_RPC_URL=http://127.0.0.1:8865 E2E_INDEXER_URL=http://localhost:42369 E2E_BASE_URL=http://localhost:3130 pnpm exec playwright test`, 12.6 minutes). After the payment destination repair and fee disclosure changes, the affected `e2e/rights.spec.ts` passed 8/8 again against a fixed production build. This includes issue, sell, resell, exercise, exact payout receipts, rejected activation/reload/recovery, collection-wide right-offer rejection, and a genuine AtomicWallet issuance with no implicit staged fallback. The separate local RPC rehearsal submits a genuinely reverted atomic transaction to prove rollback; the old generic `batch.spec.ts` still checks the batch interface with sequential sends, not atomicity.

The independent AI source review covered immutable client trees and the consequential payment repairs. It found and prompted fixes for bounded older-config discovery, stale listing resumption, shared payout recipient state, fee disclosure, and alternate NFT delivery history. Its final repair pass found no further actionable issue in that narrow slice. It did not independently rerun the suites and is not an audit.

`CANDIDATE_RUN=1 pnpm typecheck` passed for all three packages. The production web build passed with the selected local rights release. Standalone component suites passed: protocol package 32, real Anvil/Ponder indexer 12, web unit tests 2. Slither 0.11.5 analyzed 30 protocol contracts with 101 detectors and reported 25 results (`/tmp/market_metadata_slither_final.log`); the added metadata timestamp comparison enforces the documented exclusive deadline. The protocol's review found no new actionable issue. Static analysis is not an audit. The initial workspace `pnpm test` failed because Vitest collected Playwright specs; the new web Vitest include rule separates the runners, and the affected component suites were completed. Earlier browser attempts failed during development hot reload, a missing explicit dialog selector, and indexer startup; those failures were diagnosed before the fixed-build pass. A separate payout outage check initially timed out on dialog closure after its exact recipient and balance assertions passed: the framework can wait 30 seconds for the indexer plus query retries. With a bounded 60-second wait, the final desktop and mobile runs passed. No economic assertion was weakened.

Public rights deployment and cutover checks remain pending. No public contract deployment, public walkthrough, hosted infrastructure change, push or merge occurred.

The positive canonical offer walkthrough passed at both widths in `e2e/right-offer.spec.ts`. A 0.15 eth token-specific premium bid clamps its deadline to one hour before exercise expiry, settles 0.1485 eth to the issuer and 0.0015 eth in fees, leaves the underlying nft in the same account, and creates no exercise credit. Its first mobile run exposed long token IDs overlapping the approval button; wrapping the picker, step rows and full-width buttons fixed it. The affected ordinary acceptance/batch cases and canonical offer cases then passed 6/6 (`/tmp/market_client_verified_long_ids.log`, 1.9 minutes). The final read-only viewport/screenshot checks passed 2/2 again after that CSS repair.

Coverage totals **42 distinct browser cases**: the 36-case full run, two viewport cases, two payout-outage cases, and two token-specific offer cases. Affected cases were rerun after repairs rather than repeating the whole suite. No unresolved functional failure remains in these local checks.

## Final local checks and limits

- `e2e/rights-views.spec.ts`: 2/2 passed, issuance/discovery/positions at both widths with no horizontal overflow. Screenshots are in `docs/screenshots/`.
- `e2e/z-right-payments.spec.ts`: 2/2 passed at desktop and mobile against Anvil (`/tmp/market_client_verified_payment_outage.log`). The old burned account lacks indexer config; release beneficiary and own-credit withdrawal destination stay separate. The issuer receives exactly 0.95 ETH, the royalty beneficiary balance is unchanged, and 0.05 ETH remains reserved. Its first attempt failed only because the dialog could take longer than the 20-second wait while the indexer and query retries took up to 30 seconds; the final assertion waits up to 60 seconds and checks the same amounts.
- Positive token-specific right offers passed 2/2; the affected ordinary acceptance and batch paths passed again in the same 6/6 run. The complete browser set contains 42 distinct cases.
- Read-only current Sepolia identity check through `https://sepolia.gateway.tenderly.co` at block 12,158,234: the preserved legacy manifest's runtime hashes and relationships all matched (`verifyDeployment` returned no mismatches). This performed no transaction.
- No real wallet extension smoke test, signer-specific Sepolia deployment dry run, public rights walkthrough, hosted indexer/client deployment, or production cutover ran. These remain review/release steps in `DEPLOYMENT.md`. Optional Alchemy and WalletConnect paths were not exercised.
- Test Multicall3 is the real stateless runtime installed as a local Anvil predeploy, following the existing development setup. Calls execute that code; no successful RPC answers or protocol balances are mocked. Local counterparties and hostile recipients are real deployed contracts.
- Older creation configs should come from the selected indexer and are checked against the immutable account hash before any supported action. Without config, exercise/trading is disabled. A known beneficiary can still release or withdraw its recorded credit; a contract that refuses eth and cannot authorize redirection remains unable to collect.
- The seven-day older-right test mined 16,001 local blocks. The resulting old Anvil on port 8865 refused historical block 21 calls from a subsequent indexer; the remaining browser preview moved to a fresh local node and separate indexer without clearing the old node or its database. This is an environment limit of that rehearsal, not evidence of a rights contract failure. No public indexer backfill under comparable depth was run.

The final payout-outage harness now aborts only failed browser indexer GET and RPC log-discovery requests, forwarding all successful RPC work to the real node. It no longer mines the shared preview chain, so project order cannot break later indexer checks. The separate isolated SDK test retains the actual 16,001-block, seven-day-right regression. Testing the real discovery failure also exposed raw RPC diagnostic text overflowing the mobile view: log lookup failures now produce the bounded unavailable-config message, and right panels wrap long text. Canonical/deployment/config-hash authorization checks remain outside this failure handling. The affected real-RPC SDK file passed 14/14; the final browser outage file passed 2/2 (`/tmp/market_client_complete_isolated_outage.log`, 2.2 minutes), with an additional immutable source review finding no weakening of payment or account authority. Web typecheck and production build passed again. No successful service response was mocked.

## Representative signed local transaction gas

| Operation | Gas used |
| --- | --- |
| purchase: create | 127,519 |
| purchase: activate | 235,334 |
| primary: escrow | 71,277 |
| A buys entitlement | 190,675 |
| B exercises | 203,463 |
| anyone finalizes expiry | 52,195 |
| issuer recovers expired collateral | 56,945 |

The 47 recorded transactions, including deployment and fixtures, used 12,494,581 gas and 0.012734040159391815 eth of local gas. These are actual nonzero-price Anvil receipts, not public gas quotes. Hashes, actors, addresses and post-state reads are in the committed JSON evidence.

## Verified legacy Sepolia release (2026-11-16 record)

## State

Milestones M0–M11 were built and verified locally against the **order-only** protocol pin. **Legacy Sepolia (M12) is live.** Market was deployed on Sepolia at block 12,150,229; all five runtime code hashes (Market, Order implementation, FeeConfig, NFTSale, NFTBid) matched that build, FeeConfig read 1%, recipient `0xD4ba…7e72`, admin `0xCB43…17F9` (checked 2026-11-16 through Tenderly's public gateway).

| Where | What |
| --- | --- |
| https://ripe-market-v1.netlify.app | Netlify production, from `main` |
| https://deploy-sepolia--ripe-market-v1.netlify.app | Historical branch deploy of `deploy/sepolia`; PR #2 merged at `69cb488` |
| https://market-indexer-sepolia.fly.dev | Indexer (Fly.io `market-indexer-sepolia`, Postgres `market-indexer-sepolia-db`, schema `market_v1`). Stopped December 31, 2026; the database server now also serves mainnet |

## Legacy evidence (recorded 2026-11-16)

| Check | Command | Result |
| --- | --- | --- |
| Price parity | `cd packages/protocol && npx vitest run test/schedule.test.ts` | 3 passed: TS `priceAt` equals `NFTSale.priceAt` on 2,000 schedules incl. boundaries |
| Money flows | `npx vitest run test/flows.test.ts` | 8 passed: 1 ETH, 5% royalty, 1% fee → seller 0.94, royalty 0.05, fee 0.01, order empty; refunds; round trips; approvals |
| Errors | `npx vitest run test/errors.test.ts` | 7 passed: every mapped revert provoked and decoded |
| Indexer | `cd apps/indexer && npx vitest run test/indexer.test.ts` | 6 passed: fakes rejected (rogue clone Sold, spoofed event, unknown handler, garbage config), SQL price parity, time states, positions, reorg |
| SSRF guard | `cd apps/web && npx vitest run server/media.test.ts` | 1 passed |
| E2E | `cd apps/web && npx playwright test e2e/*.spec.ts` (with `pnpm dev:chain`, indexer, `next start`) | 22 passed: 11 flows × desktop 1440 and mobile 390, incl. one-prompt batch accept |
| Independent review | AI review of money, approval, indexer and server code | 2 confirmed bugs (SSRF in metadata fetch; accept broken on batching wallets) and 4 lesser findings, all fixed in `1680d83`; no economic loss or understated amount found |

## Remaining checks and limitations

1. No human audit of the client or the protocol. The protocol itself is unaudited (its STATUS.md).
2. The historical E2E result used a test wallet forwarding to Anvil's unlocked account; its batch mode ran calls one after another. The current signed AtomicWallet local rehearsal checks one atomic issuance and rollback, but no real wallet extension run (MetaMask/Coinbase) is recorded. Rights browser coverage uses the injected wallet plus a genuine owner-controlled account.
3. No mainnet-fork compatibility run through the client (real BAYC/Azuki/Opepen…). The protocol repo's own fork tests cover the contracts.
4. Tenderly's public gateway rate-limits the indexer (HTTP -32005 at 10 req/s); Ponder retries and stays at the head at 5 req/s. Heavier Sepolia traffic may need a lower rate or longer poll interval.
5. Alchemy NFT API path untested (no key); the chain fallback for metadata and holdings is what ran.
6. No Sentry or uptime monitoring configured (no accounts yet).
7. Pushes to GitHub do not trigger Netlify builds yet: Netlify's GitHub app likely lacks access to this repository. Builds so far were started through the Netlify API.
8. `pnpm audit`: 8 high and 13 moderate advisories in transitive dependencies (wallet and tooling packages), not triaged.

## Next action

Review the completed local candidate and its committed release record. PR #2 was already merged at `69cb488`; no Sepolia rights cutover is authorized under this implementation task. The Sepolia preparation sequence and separate legacy access are in [DEPLOYMENT.md](DEPLOYMENT.md).
