# Market Prints

An optional test ERC721 for Sepolia. Anyone can deploy a collection and call
`mint()` as often as they want. Each successful call mints one token to the
caller and costs gas only. IDs start at 1. Use the Transfer event from the
collection in the confirmed transaction to find the minted ID.

The collection has no admin. ERC2981 reports 5% of the sale price to the
collection deployer. For example, at 0.01 Sepolia ETH it reports 0.0005 ETH.
A marketplace decides whether to honor that royalty. The collection never
takes payment for minting. Each print has an onchain SVG and JSON metadata.

## Reproduce the frontend artifact

From the client repository root with Foundry, Solidity 0.8.30 and the Market
submodule dependencies available, run the following commands.

```sh
node test-assets/generate.mjs
node test-assets/generate.mjs --test
```

Set `MARKET_ROOT` to the path of a separate Market checkout if needed.
The build uses OpenZeppelin Contracts 5.7.0 from that checkout. The test
command also compares the ABI, creation bytecode and runtime bytecode to
`MarketPrints.ts`. Neither command submits transactions.
