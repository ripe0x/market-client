# Native Market client migration

This review branch preserves the existing ERC721 order app and adds a distinct native action inspection and simulation surface at /native-preview. The protocol module is packages/protocol/src/native.ts. It binds reads to explicit chain ID, Market address and deployed runtime hash, reads canonical action provenance and exact terms at one observed block, distinguishes unknown external backing from a passing required policy, exposes native gross asks/bids, and prepares and simulates the exact selected buy or exercise without sending a transaction.

Use the exact approved deployment configuration, never the December 7 deployment or older order API. The preview intentionally fails closed until all three NEXT_PUBLIC_NATIVE_MARKET settings are provided. No public address or secret is supplied.

The native ABI subset is compared to the compiled canonical Market and Action at protocol commit 65aaf420bcc6fce3b6ba3c60db251ab1ef091ca8. Unit tests verify identity checks and transaction encoding. The new route does not replace the existing app or indexer. Full native listings, asset discovery, wallet signing flows and indexer migration remain separate work, as does public deployment configuration and end-to-end testing with real wallets. The old client must not be retargeted to the native deployment.

The private integration test creates a fixture Rate ask, inspects it using the actual canonical deployment, simulates an owned Rate adjustment and a combined purchase and adjustment from the other fixture account, and verifies that neither simulation changes ownership, the ask or the fee rate. No transaction is sent by the native client.
