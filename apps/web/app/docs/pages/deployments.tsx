import { ethereum, rehearsal, payout } from "@/lib/mainnet";
import sepolia from "@/public/docs/sepolia-1.1.0.json";
import { CopyAddress } from "../CopyAddress";
import { A, C, Code, Table, type Doc } from "../ui";
import styles from "../Docs.module.css";

const { contracts, chainId, marketStartBlock, version } = payout ?? ethereum ?? sepolia;
const network = rehearsal ? "Ethereum fork" : ethereum ? "Ethereum mainnet" : "Sepolia";
const rpc = ethereum ? "https://mainnet.gateway.tenderly.co" : "https://sepolia.gateway.tenderly.co";
type Name = keyof typeof contracts;

function Addresses({ names }: { names: Name[] }) {
  return names.map((name) => {
    const { address, transactionHash, blockNumber, abi } = contracts[name];
    const label = name === "Action" ? "Action implementation" : name;
    return (
      <div key={name} className={styles.contract}>
        <div className={styles.contractHead}>
          <strong>{label}</strong>
          {rehearsal ? <span>Fork block {blockNumber}</span> : <A href={`https://evm.now/tx/${transactionHash}?chainId=${chainId}`}>Block {blockNumber.toLocaleString("en-US")}</A>}
          <a href={abi} download aria-label={`Download ${label} ABI`}>ABI</a>
          <CopyAddress name={label} address={address} />
        </div>
        {rehearsal ? <code>{address}</code> : <A href={`https://evm.now/address/${address}?chainId=${chainId}`}><code>{address}</code></A>}
      </div>
    );
  });
}

export const deployment: Doc = {
  slug: "deployments", group: "Resources", title: network + " contracts",
  lead: rehearsal ? "Private rehearsal only. These contracts have not been deployed to Ethereum mainnet."
    : `Market ${version} runs on ${network}. Use chain ID ${chainId} and start indexing at block ${marketStartBlock.toLocaleString("en-US")}.`,
  sections: [
    {
      id: "contracts", title: "Market and Payments",
      body: <>
        <p>Use Market to issue, trade, and exercise units. Call Payments to withdraw ETH credits. {!rehearsal && <>The <a href={"/docs/" + (ethereum ? "mainnet" : "sepolia") + "-" + version + ".json"}>deployment JSON</a> includes all ten addresses, runtime hashes, creation transactions, and ABI paths.</>}</p>
        {payout ? null : ethereum ? <p>For testing, use the <a href="/docs/sepolia-1.1.0.json">Sepolia 1.1.0 deployment</a>.</p> :
        <p>The <a href="/docs/sepolia.json">Sepolia 1.0.0 deployment</a> still holds its own orders, receipts and credit. Use a separate index for each Market. A receipt number can exist in both.</p>}
        <Addresses names={["Market", "Payments", "Action"]} />
        <p>Each issuance has its own Action address. Read <C>market.actionOf(id)</C> and use the Action ABI at that address. Never send assets to the shared implementation.</p>
      </>,
    },
    {
      id: "nfts", title: "NFT listings and fees",
      body: <>
        <p>For the <A href="/docs/quickstart">NFT walkthrough</A>, approve NFTListings for the individual ERC721 token. Buyers use NFTPolicy to find the delivery Action, then trade through Market.</p>
        <Addresses names={["NFTListings", "NFTPolicy", "FeePolicy"]} />
      </>,
    },
    {
      id: "roles", title: "Income and Rate",
      body: <>
        <p>FeePolicy issued two reusable <A href="/docs/reference/periphery#fees">Actions</A>. The Income holder can withdraw accrued fees. The Rate holder sets the fee for new listings. Call Market to exercise a unit. Both instances use the Action ABI.</p>
        <Addresses names={["Income", "Rate"]} />
        <p>Read <C>incomeId()</C> and <C>rateId()</C> on FeePolicy. Use <C>market.balanceOf(account, id)</C> to check current control. The initial owners can transfer their units.</p>
      </>,
    },
    {
      id: "metadata", title: "Metadata and artwork",
      body: <>
        <p>Call <C>market.uri(id)</C> for an Action or a claimed receipt. Metadata selects the source Action and calls RepriseRenderer for its artwork.</p>
        <Addresses names={["Metadata", "RepriseRenderer"]} />
      </>,
    },
    {
      id: "links", title: "Verify the deployment",
      body: <>
        <p>These read-only Foundry commands check the chain, vault, and NFT fee at the block where NFTListings was deployed. Use an RPC for {network} that serves historical state.</p>
        <Code lang="shell">{`
export ETH_RPC_URL=${rehearsal ? "http://127.0.0.1:PORT" : rpc}
cast chain-id
cast call ${contracts.Market.address} \\
  'payments()(address)' --block ${contracts.NFTListings.blockNumber}
cast call ${contracts.FeePolicy.address} \\
  'currentFee()(uint16,address)' --block ${contracts.NFTListings.blockNumber}
        `}</Code>
        <p>Expect <C>{chainId}</C>, the Payments address, then <C>100</C> basis points (1%) and the Income address. Check the current fee again before listing.</p>
        <p>Before signing, pin a recent block and compare the Keccak-256 hash of each contract’s <C>eth_getCode</C> bytes to its <C>runtimeHash</C> in the JSON. Reject empty code and mismatches. Check these links at the same block.</p>
        <Table head={["Contract", "Read", "Expected result"]} rows={[
          ["Market", "payments(), implementation(), metadata()", "Payments, the Action implementation, and Metadata"],
          ["Payments and Action", "market()", "Market"],
          ["Metadata", "artwork(), artworkHash()", "RepriseRenderer and its runtime hash"],
          ["NFTListings", "market(), policy()", "Market and NFTPolicy"],
          ["NFTPolicy", "market(), feePolicy(), income()", "Market, FeePolicy, and the Income Action"],
          ["FeePolicy", "market(), initialized()", "Market and true"],
        ]} />
        <p>For <A href="/docs/guides/indexing">indexing</A>, start at block <C>{marketStartBlock}</C> to include the creation of both fee Actions.</p>
      </>,
    },
    {
      id: "authority", title: "Check the specific right",
      body: <p>Code identity alone cannot establish current custody, a grant, or an order. Check <C>spec()</C> and <C>commitment()</C> on the instance. For an NFT, check <C>ownerOf</C> and <C>actionForToken</C>. For another target, read its authority and current state. <A href="/docs/guides/clients">Simulate the exact transaction</A> and verify the resulting state.</p>,
    },
  ],
};
