import { createConfig } from "ponder";
import { parseAbi } from "viem";
import { payments, release, rpc, startBlock } from "./config";

const marketEvents = parseAbi([
  "event Created(uint256 indexed id,address indexed issuer,address indexed owner,bytes32 commitment)",
  "event ActionNamed(uint256 indexed id,string name,string description)",
  "event TransferSingle(address indexed operator,address indexed from,address indexed to,uint256 id,uint256 value)",
  "event TransferBatch(address indexed operator,address indexed from,address indexed to,uint256[] ids,uint256[] values)",
  "event AskSet(uint256 indexed id,address indexed seller,uint256 quantity,uint256 price,uint256 orderId)",
  "event AskRemoved(uint256 indexed id,address indexed seller)",
  "event BidSet(uint256 indexed id,address indexed bidder,uint256 quantity,uint256 price,uint256 orderId)",
  "event BidCanceled(uint256 indexed id,address indexed bidder,uint256 amount)",
  "event Traded(uint256 indexed id,address indexed seller,address indexed buyer,uint256 quantity,uint256 gross,uint256 net,bool againstBid)",
  "event Executed(uint256 indexed id,address indexed holder,address indexed beneficiary,uint256 units,bytes32 resultHash,uint256 receiptId)",
  "event ReceiptClaimed(uint256 indexed receiptId,address indexed recipient)",
]);
const paymentEvents = parseAbi([
  "event Credited(address indexed source,address indexed recipient,uint256 amount)",
  "event Withdrawn(address indexed owner,address indexed recipient,uint256 amount)",
]);
const local = release.chainId === 31337;

export default createConfig({
  database: process.env.DATABASE_URL
    ? { kind: "postgres", connectionString: process.env.DATABASE_URL }
    : { kind: "pglite", directory: process.env.PGLITE_DIR ?? `.ponder/v1-${release.chainId}-${release.market}` },
  chains: {
    market: {
      id: release.chainId, rpc, pollingInterval: local ? 250 : 4000,
      maxRequestsPerSecond: local ? 1000 : 2, cacheRpcRequests: !local,
      ethGetLogsBlockRange: local ? undefined : 1200,
    },
  },
  contracts: {
    Market: { chain: "market", address: release.market, abi: marketEvents, startBlock },
    Payments: { chain: "market", address: payments, abi: paymentEvents, startBlock },
  },
  blocks: { head: { chain: "market", startBlock: "latest", interval: 1 } },
});
