"""Emit one verified Market 1.1.0 manifest on stdout. Requires Web3.py 7."""

import argparse
import hashlib
import json
from pathlib import Path

import requests
from web3 import Web3

RPC = "https://mainnet.gateway.tenderly.co"
PLAN_HASH = "b7bab49738aa360b8771a09cd7d7a936581e7d58b6835bb58a053f17f9d5eb25"
REHEARSAL_BLOCKS = {
    26747335: "b17f87b2af32047654e4da8dfa3d29590688df2b8b7a906781eab16cc8c73ef7",
    26744529: "52f5ca3b33737693b1c9de666d862c5a98fde5a037bbaf97829da14e2acc3ed9",
    26744910: "2107923a73e4ce333bb35d6b9f874f47c60e2d99e604e6500af015c71a2e327f",
}
PUBLIC = Path(__file__).resolve().parents[1] / "apps/web/public"


def check(condition, label):
    if not condition:
        raise SystemExit(f"Verification failed for {label}")


def reader(port):
    if port is not None:
        check(1024 <= port <= 65535, "loopback port")
    url = RPC if port is None else f"http://127.0.0.1:{port}"
    session = requests.Session()
    session.trust_env = False
    node = Web3(Web3.HTTPProvider(url, session=session, exception_retry_configuration=None,
                                  request_kwargs={"timeout": 30, "allow_redirects": False}))
    check(node.eth.chain_id == 1, "Ethereum chain ID")
    if port is not None:
        check(node.client_version.lower().startswith("anvil/") and not node.eth.accounts, "private Anvil")
        info = node.manager.request_blocking("anvil_nodeInfo", [])
        fork = info["forkConfig"]
        block = fork["forkBlockNumber"]
        check(fork["forkUrl"].rstrip("/") == RPC and block in REHEARSAL_BLOCKS
              and node.eth.get_block(block).hash.hex() == REHEARSAL_BLOCKS[block]
              and info["hardFork"] == "Osaka", "pinned fork")
    return node.eth


def manifest(plan_path, journal, port):
    raw = plan_path.read_bytes()
    check(hashlib.sha256(raw).hexdigest() == PLAN_HASH, "reviewed deployment plan")
    plan = json.loads(raw)
    rehearsal = port is not None
    if not rehearsal:
        # Unsigned rehearsal journals lack the signed operator's pre-submission context.
        check(not journal.resolve().name.startswith("rehearsal-"), "public journal")
    eth = reader(port)
    bound = eth.get_block("latest" if rehearsal else "finalized").number
    sender = Web3.to_checksum_address(plan["deployer"])
    issued = {}
    for i, step in enumerate(plan["steps"], 1):
        row = json.loads((journal / f"{i:02}.json").read_text())
        attempt = json.loads((journal / f"{i:02}.attempt").read_text())
        label = step["label"]
        h = row["hash"]
        check(attempt["hash"] == h and attempt["tx"] == row["tx"] and row["name"] == label
              and (rehearsal or "context" in attempt), label + " journal")
        r = eth.get_transaction_receipt(h)
        tx = eth.get_transaction(h)
        check(r.status == 1 and r.blockNumber == row["block"] == tx.blockNumber <= bound
              and r.transactionHash == tx.hash == Web3.to_bytes(hexstr=h)
              and r.blockHash == tx.blockHash == eth.get_block(r.blockNumber).hash
              and r.blockHash.hex() == row["blockHash"], label + " canonical receipt")
        check(tx.chainId == 1 and tx.type == 2 and tx["from"] == r["from"] == sender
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
        abi = f"/docs/abi/1.1.0/{'Action' if role else name}.json"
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
    return dict(version="1.1.0", network="mainnet", chainId=1, rehearsal=rehearsal,
                marketStartBlock=issued["Market"].blockNumber, contracts=contracts)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plan", type=Path)
    parser.add_argument("journal", type=Path)
    parser.add_argument("--fork-port", type=int)
    args = parser.parse_args()
    print(json.dumps(manifest(args.plan, args.journal, args.fork_port), indent=2))
