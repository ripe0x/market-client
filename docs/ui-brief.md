# UI brief

Condensed from the owner's Market 1.1.0 simplification brief, December 31, 2026. Keep the status current.

A person should find an item, understand what they get and for how much, buy or use it, and sell or
manage it without learning how Market works inside. Keep the monochrome look. Keep old links working.
Never drop a capability while simplifying.

| Area | Required | Status |
| --- | --- | --- |
| Header | Logo, search, Browse, Sell and the connected wallet. Browse was added because the logo alone hid the way back to listings. No hamburger. The wallet opens the account, with disconnect there. "Yours" appears nowhere. | Done, on Sepolia |
| Home | One mixed list of live listings. No Listings / Offers / Collections tabs. No Table / Grid switch. Offers, collections, unlisted and past items stay reachable through small filters. | Done, on Sepolia |
| Search | Keeps the query. Uses the same rows, artwork and prices as home. | Done, on Sepolia |
| Item | One item page from every link, showing outcome, price, expiry and the next action. | Done, on Sepolia. All listings and offers only appears when it adds to the price and offer shown. A delivered NFT says so and names its owner, with Sell for the owner. An NFT outside Market opens the same item layout with its owner, Sell for the owner and its earlier Market items |
| Buy and use | Relevant choices with a live total, then one review. | Done |
| Sell | One picker showing each NFT as itself, plus Create an Action. | Done, on Sepolia. NFTs and Actions already in Market share the picker and open their item page |
| NFT listing | Price, then what the seller receives. Quotes refresh by themselves. | Done |
| New Action | Starts from what the buyer can do. List now or set up first. | Done |
| Account | One inventory with listing as a state. Things that need the owner come first. No tabs and no large Advanced menu. | Done, on Sepolia. Urgent items only sort within loaded pages |
| Cancel | Canceling an NFT listing returns the NFT by default. Keeping it in Market is a separate choice. | Done |
| Offers and history | Handled in context. Market activity lives in the footer. | Done, on Sepolia. Receipts are listed under the activity of the Action that issued them, with Claim for the holder |
| Every state | Browse without connecting. No raw errors. Show the verified result after a transaction. | Done, on Sepolia. Rechecked disconnected, empty search, empty account, wallet rejection, throttling, an index that is down or hung, a lost transaction and a wallet that errors after sending |
