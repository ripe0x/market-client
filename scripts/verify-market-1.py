"""Emit one verified Market 1.0 manifest on stdout. Requires Web3.py 7.

Reads the deployment plan and receipt journal written by the protocol's Market 1.0
operator and checks every receipt, runtime and initial role against the network.
"""

import argparse
import hashlib
import json
from pathlib import Path
from urllib.parse import urlsplit

import requests
from requests.adapters import HTTPAdapter, Retry
from web3 import Web3

REVISION = "8d1754c4e37c8b95b4efff033159e70daf86ac84"
# plan: SHA-256 of the reviewed unsigned plan. forks: pinned rehearsal fork blocks and their hashes.
NETWORKS = {
    "sepolia": dict(chain=11155111, rpc="https://gateway.tenderly.co/public/sepolia", hardfork="amsterdam",
                    plan="a667234187f8cf07a29da58aeca5fd723a1eef501d3b03262c1585bedf0ac821",
                    forks={12456473: "e99ba52aba6c56aaf2c77ab9e61640646e3d2e617b2ecf4b8da6db873296d0c0"}),
    "mainnet": dict(chain=1, rpc="https://mainnet.gateway.tenderly.co", hardfork="osaka",
                    plan="210574df0f41a16b3f9040100c2247253e2aa55a82129c0dcd83586c57defaa5",
                    forks={26761302: "88344db7b8ceb4434e7b49caae9e109828896f9dd2676068f740291e4bf7e98b"}),
}
PUBLIC = Path(__file__).resolve().parents[1] / "apps/web/public"


def check(condition, label):
    if not condition:
        raise SystemExit(f"Verification failed for {label}")


def reader(net, port):
    if port is not None:
        check(1024 <= port <= 65535, "loopback port")
    url = net["rpc"] if port is None else f"http://127.0.0.1:{port}"
    session = requests.Session()
    session.trust_env = False
    # The public gateway answers a burst of reads with 429. Every request here is a read, so wait and repeat.
    session.mount("https://", HTTPAdapter(max_retries=Retry(
        total=6, status_forcelist=[429], allowed_methods=["POST"], backoff_factor=2)))
    node = Web3(Web3.HTTPProvider(url, session=session, exception_retry_configuration=None,
                                  request_kwargs={"timeout": 30, "allow_redirects": False}))
    check(node.eth.chain_id == net["chain"], "chain ID")
    if port is not None:
        check(node.client_version.lower().startswith("anvil/") and not node.eth.accounts, "private Anvil")
        info = node.manager.request_blocking("anvil_nodeInfo", [])
        fork = info["forkConfig"]
        block = fork["forkBlockNumber"]
        # Anvil reports only the origin of its fork URL. The pinned block hash identifies the chain.
        check(urlsplit(fork["forkUrl"]).netloc == urlsplit(net["rpc"]).netloc and block in net["forks"]
              and node.eth.get_block(block).hash.hex() == net["forks"][block]
              and info["hardFork"].lower() == net["hardfork"], "pinned fork")
    return node.eth


def manifest(network, plan_path, journal, port):
    net = NETWORKS[network]
    raw = plan_path.read_bytes()
    check(hashlib.sha256(raw).hexdigest() == net["plan"], "reviewed deployment plan")
    plan = json.loads(raw)
    rehearsal = port is not None
    # A fork journal can never produce a public manifest, and the reverse.
    check(("-fork-" in journal.resolve().name) == rehearsal, "journal matches the network")
    eth = reader(net, port)
    bound = eth.get_block("latest" if rehearsal else "finalized").number
    sender = Web3.to_checksum_address(plan["deployer"])
    issued = {}
    for i, step in enumerate(plan["steps"], 1):
        row = json.loads((journal / f"{i:02}.json").read_text())
        attempt = json.loads((journal / f"{i:02}.attempt").read_text())
        label = step["label"]
        h = row["hash"]
        check(attempt["hash"] == h and attempt["tx"] == row["tx"] and row["name"] == label, label + " journal")
        r = eth.get_transaction_receipt(h)
        tx = eth.get_transaction(h)
        check(r.status == 1 and r.blockNumber == row["block"] == tx.blockNumber <= bound
              and r.transactionHash == tx.hash == Web3.to_bytes(hexstr=h)
              and r.blockHash == tx.blockHash == eth.get_block(r.blockNumber).hash
              and r.blockHash.hex() == row["blockHash"], label + " canonical receipt")
        check(tx.chainId == net["chain"] and tx.type == 2 and tx["from"] == r["from"] == sender
              and tx.nonce == step["nonce"] and tx.value == 0
              and tx.input == Web3.to_bytes(hexstr=step["data"])
              and tx.to == r.to == row["tx"].get("to")
              and (tx.to or "").lower() == step.get("to", "")
              and r.contractAddress == row["created"]
              and (r.contractAddress or "").lower() == step.get("expectedAddress", ""), label + " transaction")
        issued[label] = r

    # Check initial bindings at the end of deployment. Rate and both rights can change later.
    block = issued["NFTListings"].blockNumber
    contracts = {}
    for name, raw_address in plan["expectedAddresses"].items():
        address = Web3.to_checksum_address(raw_address)
        runtime = Web3.to_hex(Web3.keccak(eth.get_code(address, block)))
        check(runtime == plan["expectedRuntimeKeccak"][name], name + " code")
        role = name in ("Income", "Rate")
        origin = "initialize" if role else "Market" if name in ("Action", "Payments") else name
        receipt = issued[origin]
        abi = f"/docs/abi/1.0/{'Action' if role else name}.json"
        check((PUBLIC / abi[1:]).is_file(), abi)
        contracts[name] = dict(address=address, blockNumber=receipt.blockNumber,
                               transactionHash=Web3.to_hex(receipt.transactionHash), runtimeHash=runtime, abi=abi)

    def functions(name):
        entry = contracts[name]
        abi = json.loads((PUBLIC / entry["abi"][1:]).read_text())
        return eth.contract(address=entry["address"], abi=abi).functions

    def call(fn):
        return fn.call(block_identifier=block)

    market, fees = functions("Market"), functions("FeePolicy")
    check(any(item.get("name") == "purchase" for item in market.abi), "purchase in the Market ABI")
    check(call(market.payments()) == contracts["Payments"]["address"], "Payments")
    check(call(fees.market()) == contracts["Market"]["address"] and call(fees.initialized())
          and call(fees.rate()) == plan["initialFeeBps"] == 100, "fee policy")
    for role, token, initial, holder in (
        ("Income", call(fees.incomeId()), call(fees.incomeOwner()), plan["incomeOwner"]),
        ("Rate", call(fees.rateId()), call(fees.rateOwner()), plan["rateOwner"]),
    ):
        owner = Web3.to_checksum_address(holder)
        check(initial == owner and token == int(contracts[role]["address"], 16)
              and call(market.balanceOf(owner, token)) == call(market.totalSupply(token)) == 1
              and call(market.live(token)), role)
    return dict(version="1.0", network=network, chainId=net["chain"], rehearsal=rehearsal,
                contractRevision=REVISION, marketStartBlock=issued["Market"].blockNumber, contracts=contracts)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("network", choices=NETWORKS)
    parser.add_argument("plan", type=Path)
    parser.add_argument("journal", type=Path)
    parser.add_argument("--fork-port", type=int)
    args = parser.parse_args()
    print(json.dumps(manifest(args.network, args.plan, args.journal, args.fork_port), indent=2))
