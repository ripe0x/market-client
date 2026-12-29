"use client";

import { useRef, useState } from "react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount, useChainId, usePublicClient } from "wagmi";
import { formatEther, getAddress, type Address, type PublicClient } from "viem";
import { native } from "@market/protocol";
import { releaseManifest } from "@/lib/marketRelease";
import { Invocation, CreationForm, buildTerms, deliverySignature, emptyCreation } from "./Invocation";
import styles from "./preview.module.css";

const modes = [
  ["execute", "Exercise owned units"],
  ["buy", "Buy selected ask"],
  ["buyAndExecute", "Buy and exercise"],
  ["sell", "Sell to selected bid"],
  ["ask", "Create or replace ask"],
  ["bid", "Place funded bid"],
  ["replaceBid", "Replace funded bid"],
  ["cancelAsk", "Cancel ask"],
  ["cancelBid", "Cancel bid"],
  ["sweepSurplus", "Sweep fixed surplus"],
  ["claimReceipt", "Claim receipt"],
  ["transfer", "Transfer units or receipt"],
  ["batchTransfer", "Batch transfer"],
  ["approval", "Transfer operator approval"],
  ["deposit", "Deposit settled credit"],
  ["withdraw", "Withdraw settled credit"],
  ["create", "Create action"],
  ["createAndAsk", "Create and list action"],
  ["listNFT", "Atomic NFT listing"],
] as const;
type Mode = (typeof modes)[number][0];
type Selection = {
  id: bigint;
  side: "ask" | "bid";
  maker: Address;
  order: native.NativeOrder;
  blockNumber: bigint;
};
type Page = Awaited<ReturnType<typeof native.nativeOrders>> & { side: "ask" | "bid"; id: bigint };
type Simulation = { plan: native.NativePlan; blockNumber: bigint; estimatedGas: bigint; result: string };
const json = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x), 2);
const eth = (n: bigint) => formatEther(n) + " ETH";
const expiry = (s: bigint) =>
  s === 0n
    ? "Perpetual"
    : s > 8_640_000_000_000n
      ? s.toString() + " Unix seconds"
      : new Date(Number(s) * 1000).toISOString();
const initial = {
  id: "",
  quantity: "1",
  useUnits: "1",
  number: "0",
  recipient: "",
  maker: "",
  deadline: "0",
  price: "0",
  minNet: "0",
  amount: "0",
  owner: "",
  collection: "",
  tokenId: "0",
  feeBps: "100",
  ids: "",
  quantities: "",
  spec: "",
  operator: "",
};
type Draft = typeof initial;
function Position({ position: p }: { position: native.NativePosition }) {
  return (
    <>
      <dt>Unit holder</dt>
      <dd>{p.holder}</dd>
      {p.seller && (
        <>
          <dt>Seller</dt>
          <dd>{p.seller}</dd>
        </>
      )}
      {p.beneficiary && (
        <>
          <dt>Beneficiary</dt>
          <dd>{p.beneficiary}</dd>
        </>
      )}
      <dt>Units exercised</dt>
      <dd>{p.unitsUsed.toString()}</dd>
      {p.unitsRetained !== undefined && (
        <>
          <dt>Purchased units retained</dt>
          <dd>{p.unitsRetained.toString()}</dd>
        </>
      )}
      {p.unitsUsed > 0n && p.spec.consumable && (
        <>
          <dt>Receipt claimant</dt>
          <dd>{p.holder}</dd>
        </>
      )}
      <dt>Use</dt>
      <dd>{p.spec.consumable ? "Consumable" : "Reusable"}</dd>
      <dt>Expiry</dt>
      <dd>{expiry(p.spec.deadline)}</dd>
    </>
  );
}

export default function NativePreview() {
  const { address: account } = useAccount();
  const chain = useChainId();
  // Detach pending results as well as the displayed quote when the wallet changes.
  return <Inspector key={chain + "-" + account} account={account} />;
}

function Inspector({ account }: { account?: Address }) {
  const pub = usePublicClient() as PublicClient | undefined;
  const operation = useRef<HTMLSelectElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const [draft, setDraft] = useState(initial);
  const [signature, setSignature] = useState("");
  const [raw, setRaw] = useState(false);
  const [creation, setCreation] = useState(emptyCreation);
  const [built, setBuilt] = useState<Awaited<ReturnType<typeof buildTerms>> | null>(null);
  const [mode, setMode] = useState<Mode>("execute");
  const [approved, setApproved] = useState(false);
  const [inspection, setInspection] = useState<native.NativeInspection | null>(null);
  const [receipt, setReceipt] = useState<Awaited<ReturnType<typeof native.inspectNativeReceipt>> | null>(null);
  const [credits, setCredits] = useState<Awaited<ReturnType<typeof native.inspectNativeCredits>> | null>(null);
  const [orders, setOrders] = useState<Page | null>(null);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [simulation, setSimulation] = useState<Simulation | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const clear = () => {
    setInspection(null);
    setReceipt(null);
    setOrders(null);
    setSelected(null);
    setSimulation(null);
    setCredits(null);
  };
  function prepareExit(next: "claimReceipt" | "withdraw", amount?: bigint) {
    setMode(next);
    setSimulation(null);
    setError("");
    setDraft((d) => ({ ...d, amount: amount?.toString() ?? d.amount, recipient: account ?? "" }));
    operation.current?.focus();
  }
  let deployment: native.NativeDeployment | undefined;
  let configError = "";
  try {
    deployment = native.nativeDeployment(
      process.env.NEXT_PUBLIC_NATIVE_MARKET_CHAIN_ID,
      process.env.NEXT_PUBLIC_NATIVE_MARKET_ADDRESS,
      process.env.NEXT_PUBLIC_NATIVE_MARKET_RUNTIME_HASH,
      {
        nftPolicy: native.optionalNativeIdentity(
          process.env.NEXT_PUBLIC_NATIVE_NFT_POLICY_ADDRESS,
          process.env.NEXT_PUBLIC_NATIVE_NFT_POLICY_RUNTIME_HASH,
        ),
        nftListings: native.optionalNativeIdentity(
          process.env.NEXT_PUBLIC_NATIVE_NFT_LISTINGS_ADDRESS,
          process.env.NEXT_PUBLIC_NATIVE_NFT_LISTINGS_RUNTIME_HASH,
        ),
      },
    );
  } catch (e) {
    configError = e instanceof Error ? e.message : "Native deployment unavailable.";
  }
  function change(key: keyof Draft, value: string) {
    setDraft((d) => ({ ...d, [key]: value }));
    setSimulation(null);
    if (key === "id") {
      setSignature("");
      setMessage("");
      setInspection(null);
      setReceipt(null);
      setOrders(null);
      setSelected(null);
    }
    if (key === "maker") setSelected(null);
    if (key === "owner") setCredits(null);
    if (key === "collection" || key === "tokenId") setMessage("");
    setError("");
  }
  const field = (label: string, key: keyof Draft, placeholder?: string) => (
    <label key={key}>
      {label}
      <input
        value={draft[key]}
        placeholder={placeholder}
        disabled={busy}
        onChange={(e) => change(key, e.target.value)}
      />
    </label>
  );
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    setSimulation(null);
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      requestAnimationFrame(() => alert.current?.focus());
    } finally {
      setBusy(false);
    }
  }
  const available = !!pub && !!deployment;
  const id = () => native.uintText(draft.id);
  const num = (key: keyof Draft) => native.uintText(draft[key]);
  const address = (key: keyof Draft, fallback?: Address) => getAddress(draft[key].trim() || fallback || "");
  const inspect = () =>
    run(async () => {
      if (!pub || !deployment) return;
      clear();
      const token = id();
      if (token >= 1n << 160n) setReceipt(await native.inspectNativeReceipt(pub, deployment, token, account));
      else setInspection(await native.inspectNativeAction(pub, deployment, token, account));
    });
  const loadOrders = (side: "ask" | "bid", cursor = 0n) =>
    run(async () => {
      if (!pub || !deployment) return;
      const token = id();
      const page = await native.nativeOrders(pub, deployment, token, side, cursor);
      setOrders({ ...page, id: token, side });
    });
  const choose = (choice: Selection) => {
    setSelected(choice);
    setDraft((d) => ({ ...d, maker: choice.maker }));
    setSimulation(null);
  };
  const named = (side: "ask" | "bid", maker?: Address) =>
    run(async () => {
      if (!pub || !deployment) return;
      setSelected(null);
      const token = id();
      const x = await native.nativeOrder(pub, deployment, token, side, maker ?? address("maker"));
      if (maker && x.order.orderId === 0n) throw new Error("No outstanding bid for this account.");
      choose({ ...x, id: token, side });
      if (maker)
        setDraft((d) => ({ ...d, quantity: x.order.quantity.toString(), price: x.order.price.toString() }));
    });
  const readCredits = () =>
    run(async () => {
      if (!pub || !deployment) return;
      setCredits(null);
      setCredits(await native.inspectNativeCredits(pub, deployment, address("owner", account)));
    });
  const discover = () =>
    run(async () => {
      if (!pub || !deployment) return;
      clear();
      setSignature("");
      const x = await native.discoverNativeNFT(pub, deployment, address("collection"), num("tokenId"));
      if (x.id === 0n) {
        setDraft((d) => ({ ...d, id: "" }));
        setMessage("No matching live action was found at block " + x.blockNumber);
        return;
      }
      const found = await native.inspectNativeAction(pub, deployment, x.id, account);
      setDraft((d) => ({ ...d, id: x.id.toString() }));
      setSignature(deliverySignature);
      setInspection(found);
      setMessage(
        "Custody matched the configured NFT policy at block " +
          x.blockNumber +
          ". Recheck delivery after exercise.",
      );
    });
  const ownBid =
    selected?.side === "bid" &&
    selected.order.orderId !== 0n &&
    selected.maker.toLowerCase() === account?.toLowerCase()
      ? selected.order
      : null;
  const creating = mode === "create" || mode === "createAndAsk";
  const build = () =>
    run(async () => {
      if (!pub || !deployment) return;
      setBuilt(null);
      setBuilt(await buildTerms(pub, deployment, creation));
    });
  const simulate = () =>
    run(async () => {
      if (!pub || !deployment || !account) return;
      const q = () => num("quantity"),
        recipient = () => address("recipient", account),
        minNet = () => num("minNet"),
        price = () => num("price");
      let plan: native.NativePlan;
      if (mode === "buy" || mode === "buyAndExecute" || mode === "sell") {
        const side = mode === "sell" ? "bid" : "ask";
        if (!selected || selected.id !== id() || selected.side !== side || selected.order.orderId === 0n)
          throw new Error("Select the exact named " + side + " from the order reads first.");
        if (q() > selected.order.quantity) throw new Error("Selected order has insufficient displayed quantity.");
        const common = {
          id: id(),
          account,
          quantity: q(),
          orderId: selected.order.orderId,
          expectedGross: q() * selected.order.price,
          deadline: num("deadline"),
        };
        plan =
          mode === "sell"
            ? await native.planNativeSell(pub, deployment, { ...common, bidder: selected.maker, minNet: minNet() })
            : await native.planNativeBuy(pub, deployment, {
                ...common,
                seller: selected.maker,
                ...(mode === "buyAndExecute"
                  ? { useUnits: num("useUnits"), beneficiary: recipient(), number: num("number") }
                  : {}),
              });
      } else if (mode === "execute") {
        plan = await native.planNativeExecution(pub, deployment, {
          id: id(),
          account,
          quantity: q(),
          beneficiary: recipient(),
          number: num("number"),
        });
      } else {
        let op: native.NativeOperation;
        switch (mode) {
          case "create":
          case "createAndAsk": {
            const spec = raw ? native.parseNativeSpec(draft.spec) : built?.spec;
            if (!spec) throw new Error("Build the action terms first.");
            op = {
              kind: mode,
              spec,
              owner: address("owner", account),
              price: mode === "createAndAsk" ? price() : 0n,
              minNet: mode === "createAndAsk" ? minNet() : 0n,
            };
            break;
          }
          case "listNFT":
            op = {
              kind: mode,
              collection: address("collection"),
              tokenId: num("tokenId"),
              feeBps: Number(num("feeBps")),
              price: price(),
              minNet: minNet(),
            };
            break;
          case "ask":
            op = { kind: mode, id: id(), quantity: q(), price: price(), minNet: minNet() };
            break;
          case "bid":
            op = { kind: mode, id: id(), quantity: q(), price: price() };
            break;
          case "replaceBid":
            if (!ownBid || selected?.id !== id()) throw new Error("Read your outstanding bid first.");
            op = {
              kind: mode,
              id: id(),
              expectedOrderId: ownBid.orderId,
              expectedRemaining: ownBid.quantity,
              quantity: q(),
              price: price(),
            };
            break;
          case "cancelAsk":
          case "cancelBid":
          case "sweepSurplus":
            op = { kind: mode, id: id() };
            break;
          case "claimReceipt":
            op = { kind: mode, id: id(), recipient: recipient() };
            break;
          case "transfer":
            op = { kind: mode, id: id(), quantity: q(), recipient: recipient(), from: address("owner", account) };
            break;
          case "batchTransfer":
            op = {
              kind: mode,
              ids: draft.ids.split(",").map((x) => native.uintText(x)),
              quantities: draft.quantities.split(",").map((x) => native.uintText(x)),
              recipient: recipient(),
              from: address("owner", account),
            };
            break;
          case "approval":
            op = { kind: mode, operator: address("operator"), approved };
            break;
          case "deposit":
          case "withdraw":
            op = { kind: mode, recipient: recipient(), amount: num("amount") };
            break;
        }
        plan = await native.planNativeOperation(pub, deployment, account, op);
      }
      const result = await native.simulateNative(pub, deployment, plan.call);
      setSimulation({ plan, ...result });
    });
  const trade = ["buy", "buyAndExecute", "sell"].includes(mode);
  const quantityNeeded = [
    "execute",
    "buy",
    "buyAndExecute",
    "sell",
    "ask",
    "bid",
    "replaceBid",
    "transfer",
  ].includes(mode);
  const recipientNeeded = [
    "execute",
    "buyAndExecute",
    "claimReceipt",
    "transfer",
    "batchTransfer",
    "deposit",
    "withdraw",
  ].includes(mode);
  const priceNeeded = ["ask", "bid", "replaceBid", "createAndAsk", "listNFT"].includes(mode);
  const minimumNeeded = ["sell", "ask", "createAndAsk", "listNFT"].includes(mode);
  const ownerNeeded = ["create", "createAndAsk", "transfer", "batchTransfer"].includes(mode);
  const renderOrder = (
    side: "ask" | "bid",
    maker: Address,
    order: native.NativeOrder,
    token: bigint,
    blockNumber: bigint,
  ) => (
    <div className={styles.notice} key={side + maker + order.orderId.toString()}>
      <div className={styles.mono}>{maker}</div>
      <p>
        {side === "ask" ? "Ask" : "Bid"} #{order.orderId.toString()} · {order.quantity.toString()} units ·{" "}
        {eth(order.price)} each
      </p>
      {side === "ask" && <p>Seller minimum per unit {eth(order.minNetPerUnit)}</p>}
      <button
        disabled={busy || order.orderId === 0n}
        onClick={() => choose({ id: token, side, maker, order, blockNumber })}
      >
        Select order
      </button>
    </div>
  );
  const abiField = (
    <label>
      Function declaration (optional)
      <input
        className={styles.mono}
        value={signature}
        disabled={busy}
        placeholder={deliverySignature}
        onChange={(e) => setSignature(e.target.value)}
      />
    </label>
  );
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Market {deployment && releaseManifest(deployment)?.version}</p>
          <h1>Native action inspector</h1>
        </div>
        <ConnectButton />
      </header>
      <p>
        Inspect commitments, orders and credits, then simulate the exact operation from your connected account.
        Nothing on this page signs or submits transactions.
      </p>
      {configError ? (
        <p role="status" className={styles.notice}>
          {configError} Configure the approved chain, address and runtime hash.
        </p>
      ) : (
        <p className={styles.mono}>
          Chain {deployment?.chainId} · {deployment?.market}
        </p>
      )}
      <section className={styles.panel}>
        <h2>Inspect</h2>
        {field("Action or receipt ID", "id", "0x… or decimal")}
        <button disabled={!available || busy || !draft.id.trim()} onClick={inspect}>
          Inspect ID
        </button>
        <div className={styles.fields}>
          {field("NFT collection", "collection")}
          {field("NFT ID", "tokenId")}
        </div>
        <button disabled={!available || busy || !deployment?.nftPolicy} onClick={discover}>
          Find canonical NFT action
        </button>
        {field("Credit owner (blank: connected account)", "owner")}
        <button disabled={!available || busy || (!account && !draft.owner)} onClick={readCredits}>
          Read settled credit
        </button>
        {credits && (
          <p className={styles.mono}>
            {credits.owner}: {eth(credits.credit)} · block {credits.blockNumber.toString()}
          </p>
        )}
        {credits && account && credits.owner.toLowerCase() === account.toLowerCase() && credits.credit > 0n && (
          <button disabled={busy} onClick={() => prepareExit("withdraw", credits.credit)}>
            Prepare withdrawal
          </button>
        )}
        {message && <p role="status">{message}</p>}
      </section>
      {receipt && (
        <section className={styles.panel}>
          <h2>Historical receipt</h2>
          <dl className={styles.details}>
            <dt>Source action</dt>
            <dd>{receipt.source.toString()}</dd>
            <dt>Exercising holder</dt>
            <dd>{receipt.holder}</dd>
            <dt>Beneficiary</dt>
            <dd>{receipt.beneficiary}</dd>
            <dt>Units</dt>
            <dd>{receipt.quantity.toString()}</dd>
            <dt>Result hash</dt>
            <dd>{receipt.resultHash}</dd>
            <dt>Claim state</dt>
            <dd>{receipt.supply === 1n ? "Claimed" : "Unclaimed"}</dd>
            <dt>Connected balance</dt>
            <dd>{receipt.balance?.toString() ?? "Unknown"}</dd>
            <dt>Observed block</dt>
            <dd>{receipt.blockNumber.toString()}</dd>
          </dl>
          <p>
            A permanent record exists before the optional collectible is claimed. Only the exercising holder can
            claim it. A helper must offer its own claim path.
          </p>
          {receipt.supply === 0n && account?.toLowerCase() === receipt.holder.toLowerCase() && (
            <button disabled={busy} onClick={() => prepareExit("claimReceipt")}>
              Prepare receipt claim
            </button>
          )}
        </section>
      )}
      {inspection && (
        <>
          <section className={styles.panel}>
            <h2>Committed operation</h2>
            <Invocation spec={inspection.spec} signature={signature} />
            {abiField}
            <dl className={styles.details}>
              <dt>Observed block</dt>
              <dd>{inspection.blockNumber.toString()}</dd>
              <dt>Action</dt>
              <dd>{inspection.action}</dd>
              <dt>Issuer</dt>
              <dd>{inspection.issuer}</dd>
              <dt>Commitment</dt>
              <dd>{inspection.commitment}</dd>
              <dt>Lifecycle</dt>
              <dd>
                {inspection.supply === 0n
                  ? "Exhausted"
                  : inspection.expired
                    ? "Expired"
                    : inspection.live
                      ? "Live"
                      : "Unavailable"}{" "}
                · {inspection.spec.consumable ? "Consumable" : "Reusable"}
              </dd>
              <dt>Outstanding / issued</dt>
              <dd>
                {inspection.supply.toString()} of {inspection.spec.supply.toString()}
              </dd>
              <dt>Max units per invocation</dt>
              <dd>{inspection.spec.maxUnits.toString()}</dd>
              <dt>Connected balance</dt>
              <dd>{inspection.balance?.toString() ?? "Unknown"}</dd>
              <dt>Selector</dt>
              <dd>{inspection.spec.selector}</dd>
              <dt>External authority</dt>
              <dd>
                {inspection.availability === "policy-check-passed"
                  ? "Required policy passed at observed block"
                  : inspection.availability === "unknown"
                    ? "Unknown. Check the target grant or custody directly."
                    : "Required check failed or unavailable"}
              </dd>
              <dt>Use cost per unit</dt>
              <dd>{eth(inspection.spec.valuePerUnit)}</dd>
              <dt>Surplus destination</dt>
              <dd>{inspection.spec.surplusTo}</dd>
              <dt>Expiry</dt>
              <dd>{expiry(inspection.spec.deadline)}</dd>
            </dl>
            <p>
              Check the target for permissions, custody and prepaid funds. A quote can succeed before the target
              grants permission.
            </p>
            {inspection.expired && inspection.supply > 0n && (
              <p>Expired units remain transferable. Native trading and exercise have ended.</p>
            )}
            <details>
              <summary>Complete immutable specification</summary>
              <pre>{json(inspection.spec)}</pre>
            </details>
          </section>
          <section className={styles.panel}>
            <h2>Native orders</h2>
            {!inspection.live ? (
              <p>Trading has ended. Unfilled bids remain available for cancellation.</p>
            ) : (
              <>
                {inspection.ask[1].orderId !== 0n ? (
                  renderOrder("ask", ...inspection.ask, inspection.id, inspection.blockNumber)
                ) : (
                  <p>No gross ask.</p>
                )}
                {inspection.bid[1].orderId !== 0n ? (
                  renderOrder("bid", ...inspection.bid, inspection.id, inspection.blockNumber)
                ) : (
                  <p>No funded bid.</p>
                )}
                <p>
                  Best gross records may not be fillable. Standing orders trade current permission state; external
                  permissions and accrued income can change.
                </p>
              </>
            )}
          </section>
        </>
      )}
      <section className={styles.panel}>
        <h2>Find a named order</h2>
        {field("Seller or bidder", "maker")}
        <button disabled={!available || busy || !draft.id || !draft.maker} onClick={() => named("ask")}>
          Read seller ask
        </button>{" "}
        <button disabled={!available || busy || !draft.id || !draft.maker} onClick={() => named("bid")}>
          Read bidder bid
        </button>
        <p>
          <button disabled={!available || busy || !draft.id} onClick={() => loadOrders("ask")}>
            Page asks
          </button>{" "}
          <button disabled={!available || busy || !draft.id} onClick={() => loadOrders("bid")}>
            Page bids
          </button>
        </p>
        {orders && (
          <>
            <p>
              {orders.side} page at block {orders.blockNumber.toString()}. Heap order is not price sorted; refresh
              after mutations.
            </p>
            {orders.rows.map((x) => renderOrder(orders.side, x.maker, x.order, orders.id, orders.blockNumber))}
            {orders.next !== 0n && (
              <button disabled={busy} onClick={() => loadOrders(orders.side, orders.next)}>
                Next page
              </button>
            )}
          </>
        )}
        {selected && (
          <p className={styles.notice}>
            Selected {selected.side} #{selected.order.orderId.toString()} from {selected.maker},{" "}
            {selected.order.quantity.toString()} units at {eth(selected.order.price)} per unit, block{" "}
            {selected.blockNumber.toString()}.
          </p>
        )}
      </section>
      <section className={styles.panel}>
        <h2>Simulate native operation</h2>
        <label>
          Operation
          <select
            ref={operation}
            value={mode}
            disabled={busy}
            onChange={(e) => {
              setMode(e.target.value as Mode);
              setSimulation(null);
              setError("");
            }}
          >
            {modes.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        {mode === "replaceBid" && (
          <>
            <button disabled={!available || busy || !account || !draft.id} onClick={() => named("bid", account)}>
              Read my bid
            </button>
            {ownBid && (
              <p role="status">
                Bid #{ownBid.orderId.toString()} · {ownBid.quantity.toString()} remaining at {eth(ownBid.price)}{" "}
                each · {eth(ownBid.quantity * ownBid.price)} in escrow
              </p>
            )}
          </>
        )}
        <div className={styles.fields}>
          {quantityNeeded && field(mode === "replaceBid" ? "New remaining quantity" : "Quantity", "quantity")}
          {mode === "buyAndExecute" && field("Units to exercise", "useUnits")}
          {["execute", "buyAndExecute"].includes(mode) &&
            field("Bounded numeric input (wei for Income)", "number")}
          {recipientNeeded && field("Recipient or beneficiary", "recipient", account)}
          {ownerNeeded && field("Initial owner or transfer source", "owner", account)}
          {priceNeeded &&
            field(mode === "replaceBid" ? "New price per unit (wei)" : "Price per unit (wei)", "price")}
          {minimumNeeded &&
            field(
              mode === "sell" ? "Minimum total seller net (wei)" : "Minimum seller net per unit (wei)",
              "minNet",
            )}
          {trade && field("Transaction deadline (Unix seconds; 0 none)", "deadline")}
          {["deposit", "withdraw"].includes(mode) && field("Amount (wei)", "amount")}
          {mode === "batchTransfer" && (
            <>
              {field("IDs, comma separated", "ids")}
              {field("Quantities, comma separated", "quantities")}
            </>
          )}
          {mode === "approval" && (
            <>
              {field("Transfer operator", "operator")}
              <label>
                <input
                  type="checkbox"
                  checked={approved}
                  disabled={busy}
                  onChange={(e) => {
                    setApproved(e.target.checked);
                    setSimulation(null);
                  }}
                />
                Approve operator
              </label>
            </>
          )}
          {mode === "listNFT" && (
            <>
              {field("Collection", "collection")}
              {field("NFT ID", "tokenId")}
              {field("Expected fee bps", "feeBps")}
            </>
          )}
        </div>
        {creating && (
          <>
            <label>
              Specification format
              <select
                value={raw ? "raw" : "builder"}
                disabled={busy}
                onChange={(e) => {
                  setRaw(e.target.value === "raw");
                  setSimulation(null);
                  setError("");
                }}
              >
                <option value="builder">One use from a function declaration</option>
                <option value="raw">Advanced · raw JSON</option>
              </select>
            </label>
            {raw ? (
              <>
                <label>
                  Immutable Spec JSON (integer fields as strings)
                  <textarea
                    rows={12}
                    value={draft.spec}
                    disabled={busy}
                    onChange={(e) => change("spec", e.target.value)}
                  />
                </label>
                {inspection && (
                  <button disabled={busy} onClick={() => change("spec", json(inspection.spec))}>
                    Use inspected terms as a starting point
                  </button>
                )}
                {built && (
                  <button disabled={busy} onClick={() => change("spec", json(built.spec))}>
                    Copy built terms into JSON
                  </button>
                )}
              </>
            ) : (
              <>
                <CreationForm
                  form={creation}
                  busy={busy}
                  available={available}
                  build={build}
                  change={(next) => {
                    setCreation(next);
                    setBuilt(null);
                    setSimulation(null);
                    setError("");
                  }}
                />
                {built && (
                  <>
                    <Invocation spec={built.spec} signature={creation.signature} />
                    <p className={styles.mono}>
                      Target code hash at block {built.blockNumber.toString()} · {built.spec.targetHash}
                    </p>
                    <details>
                      <summary>Complete generated specification</summary>
                      <pre>{json(built.spec)}</pre>
                    </details>
                  </>
                )}
              </>
            )}
            <p>Issuance alone does not grant authority. Review every term and target independently.</p>
          </>
        )}
        {(mode === "transfer" || mode === "batchTransfer") && (
          <p className={styles.notice}>
            A contract can accept units and still have no way to exercise or transfer them. Check its exit path
            first.
          </p>
        )}
        {mode === "approval" && (
          <p>Operator approval covers transfers of every ID in this Market. Only the holder can exercise units.</p>
        )}
        {mode === "listNFT" && (
          <p>
            Approve the configured helper for this exact NFT before simulating listing. The helper checks actual
            ownership and deposits atomically.
          </p>
        )}
        <button
          disabled={
            !available || busy || !account || (mode === "replaceBid" && !ownBid) || (creating && !raw && !built)
          }
          onClick={simulate}
        >
          {busy ? "Reading or simulating…" : account ? "Simulate exact transaction" : "Connect wallet to simulate"}
        </button>
        {simulation && (
          <section className={styles.notice}>
            <h3>Simulation succeeded at observed state</h3>
            {simulation.plan.position && (
              <>
                <Invocation
                  spec={simulation.plan.position.spec}
                  signature={creating ? (raw ? "" : creation.signature) : signature}
                  preview={simulation.plan.invocation}
                />
                {!creating && !inspection && abiField}
              </>
            )}
            <dl className={styles.details}>
              <dt>Actual caller</dt>
              <dd>{simulation.plan.call.account}</dd>
              <dt>Destination</dt>
              <dd>{simulation.plan.call.to}</dd>
              <dt>Simulation block</dt>
              <dd>{simulation.blockNumber.toString()}</dd>
              <dt>Preparation block</dt>
              <dd>{simulation.plan.call.blockNumber.toString()}</dd>
              <dt>Exact ETH sent</dt>
              <dd>{eth(simulation.plan.call.value)}</dd>
              {simulation.plan.position && <Position position={simulation.plan.position} />}
              {simulation.plan.orderId !== undefined && (
                <>
                  <dt>{mode === "replaceBid" ? "Previous order ID" : "Order ID"}</dt>
                  <dd>{simulation.plan.orderId.toString()}</dd>
                </>
              )}
              {simulation.plan.bidEscrow !== undefined && (
                <>
                  <dt>New bid escrow</dt>
                  <dd>{eth(simulation.plan.bidEscrow)}</dd>
                </>
              )}
              {simulation.plan.gross !== undefined && (
                <>
                  <dt>Gross price</dt>
                  <dd>{eth(simulation.plan.gross)}</dd>
                </>
              )}
              {simulation.plan.net !== undefined && (
                <>
                  <dt>Quoted seller credit</dt>
                  <dd>{eth(simulation.plan.net)}</dd>
                </>
              )}
              {simulation.plan.deductions?.map((p, i) => (
                <div key={i} style={{ display: "contents" }}>
                  <dt>{p.label}</dt>
                  <dd>
                    {eth(p.amount)} to {p.recipient}
                  </dd>
                </div>
              ))}
              {simulation.plan.executionValue !== undefined && (
                <>
                  <dt>Use cost in this transaction</dt>
                  <dd>{eth(simulation.plan.executionValue)}</dd>
                </>
              )}
              {simulation.plan.refund !== undefined && (mode !== "replaceBid" || simulation.plan.refund > 0n) && (
                <>
                  <dt>Expected credit release</dt>
                  <dd>
                    {eth(simulation.plan.refund)}
                    {simulation.plan.refundTo ? " to " + simulation.plan.refundTo : ""}
                  </dd>
                </>
              )}
              {simulation.plan.credit !== undefined && (
                <>
                  <dt>Observed caller credit</dt>
                  <dd>{eth(simulation.plan.credit)}</dd>
                </>
              )}
              <dt>Estimated gas</dt>
              <dd>{simulation.estimatedGas.toString()}</dd>
              <dt>Calldata</dt>
              <dd>{simulation.plan.call.data}</dd>
              <dt>Return bytes</dt>
              <dd>{simulation.result}</dd>
            </dl>
            {simulation.plan.description && <p>{simulation.plan.description}</p>}
            <p>
              Economic reads are observations at the preparation block. State and required gas may change.
              Successful return bytes do not certify arbitrary external effects. No transaction was submitted.
            </p>
          </section>
        )}
      </section>
      {error && (
        <p ref={alert} tabIndex={-1} role="alert" className={styles.notice}>
          Read or simulation failed. {error}
        </p>
      )}
    </main>
  );
}
