# Interface copy

Start with no copy. Add a line only if it changes a decision or prevents a mistake
at this step. If removing it changes nothing, remove it.

1. Fix the control first. If a control needs a sentence, change its default, label
   or layout. Prefill values instead of explaining blank fields.
2. Say it once, at the step where it matters. Never repeat a heading, button,
   value or earlier warning.
3. Check, don't caveat. If the app can test something, test it and show the result.
   Never tell people to check a target, permission or outcome without a direct link.
4. A warning must be conditional. If it would show on most items, it is not a
   warning. Show nothing while its data is loading.
5. Always show: total cost, recipient when it isn't the connected wallet, approval
   scope, anything irreversible, partial completion and how to recover.
6. Show buyers what they pay and sellers what they receive. Never show one side
   the other's deductions in the main summary.
7. Every claim about behavior must match the contracts. Say what happens to the
   asset as well as the money when something fails.
8. No raw errors. Library, RPC and wallet errors go through `apps/web/lib/rpcError.ts`:
   `rpcMessage` for anything that can end in a wallet request, `readMessage` for page
   reads. Say what happened and what to do next. If a transaction may have been sent,
   never suggest retrying before checking.
9. Quantities above 1 always say "each" or "total".
10. Block numbers, hashes, selectors, gas units and simulation results belong in
    Technical details only.

## Words

| Use | Not |
| --- | --- |
| Balance | credit, proceeds, settled credit |
| Market fee | native NFT fee, application fee |
| Creator | issuer |
| Seller | selling holder, holder |
| Recipient | beneficiary |
| You receive | expected seller net |
| Cancel listing | remove listing |

`pnpm --filter @market/web lint:styles` also rejects the retired words in
`apps/web/lib/words.ts`. Existing screens still use some of the old words. Change them when you touch the
screen. Protocol terms are fine in docs, Technical details and the transaction inspector.

## Before merging a UI change

Check it disconnected, connected, as owner, empty, loading, failed and partly
complete. For each new string, state the mistake it prevents.
