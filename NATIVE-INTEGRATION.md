# Native Market client migration

This review branch preserves the existing ERC721 order app and adds a distinct native action inspection and exact transaction simulation surface at /native-preview. The protocol module is packages/protocol/src/native.ts. It binds reads to explicit chain ID, Market address and deployed runtime hash, anchors reads to a fresh uncached block, reads canonical action provenance and exact terms, and distinguishes unknown external backing from a passing required policy.

The inspector supports named orders and paginated gross ask/bid inspection, action and receipt inspection, exact creation and creation-plus-ask, listing and cancellation, funded bid and cancellation, acquisition, combined acquisition and execution, acceptance of a named bid, owned exercise, surrender, surplus sweep, receipt claim, single and batch transfer, operator approval, credit deposit and withdrawal. The explicitly configured canonical NFT helpers also support discovery and atomic listing. Each typed plan identifies the actual account, target, call data, transaction value and applicable order ID, deadline, price, seller minimum, execution funding and recipient. The preview displays observed block numbers, exact gross/net and deductions, expected credit release and simulation result. NFT fee and royalty labels require verified canonical policy identity; generic policy deductions are not automatically labelled as fees or royalties.

Use the exact approved deployment configuration, never the December 7 deployment or older order API. The preview intentionally fails closed until all three NEXT_PUBLIC_NATIVE_MARKET settings are provided. Optional NFT helper identity settings in apps/web/.env.example must match the approved deployment to enable their respective paths. No public address or secret is supplied.

## Qualification

Exact tested client source: cf1c0dcdccbc302b07a3e6b1fda60206b1517b96. Exact core source: a543c3ca644e4f1ec5a49f9492d327bb47becd84. [Successful client run](https://github.com/ripe0x/market-client/actions/runs/48832136429).

The native ABI subset is compared with compiled canonical Market, Action, Payments, NFTListings and NFTPolicy. Both workspace TypeScript checks, five unit tests, one ABI comparison test and two private canonical-deployment integration tests passed. The lifecycle test simulates every supported native operation with observed chain state and verifies no transaction is mined by simulation. Explicit fixture transactions are separately confined to local Anvil. The NFT test creates a real local royalty-bearing NFT listing and observes the exact 1 ETH gross, 0.94 ETH seller net, 0.01 ETH native fee and 0.05 ETH royalty. No wallet signing or broadcast is performed by the preview. The preceding run revealed cached block-number reads after fixture transactions; native reads now use an uncached head, with regression coverage.

## Boundary

The new route does not replace the existing app or indexer. Full legacy client migration, production wallet signing flows, end-to-end testing with real wallets and approved production deployment configuration remain separate launch work. The old client must not be retargeted to the native deployment. A simulation checks observed state, not future execution or arbitrary external target honesty.
