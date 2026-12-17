"use client";

import { useState } from "react";
import { parseAbi, parseEventLogs, zeroAddress } from "viem";
import { native } from "@market/protocol";
import { Button } from "@/components/ui";
import { ConnectWallet } from "@/components/screens";
import { buildTerms, CreationForm, emptyCreation, Invocation } from "@/app/native-preview/Invocation";
import { useMarket } from "./useMarket";
import { amount, eth, Terms, validAddress, type Context } from "./Trade";
import styles from "./Action.module.css";

const eventAbi = parseAbi([
  "event Created(uint256 indexed id,address indexed issuer,address indexed owner,bytes32 commitment)",
]);

export function Create() {
  const ctx = useMarket();
  if (!ctx.account) return <ConnectWallet to="create an Action" />;
  return <Editor key={ctx.account} ctx={ctx} />;
}

type Issue = {
  op: Extract<native.NativeOperation, { kind: "create" | "createAndAsk" }>;
  gas: bigint;
  prepared: bigint;
  simulated: bigint;
};

function Editor({ ctx }: { ctx: Context }) {
  const { account, pub, d, pending } = ctx;
  const [form, change] = useState({ ...emptyCreation, surplus: String(account) });
  const [owner, setOwner] = useState<string>(account!);
  const [raw, setRaw] = useState(false);
  const [json, setJson] = useState("");
  const [supply, setSupply] = useState("1");
  const [limit, setLimit] = useState("1");
  const [cost, setCost] = useState("0");
  const [deadline, setDeadline] = useState("");
  const [consumable, setConsumable] = useState(true);
  const [listing, setListing] = useState(false);
  const [price, setPrice] = useState("");
  const [ack, setAck] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [issue, setIssue] = useState<Issue>();
  const [created, setCreated] = useState<{ id?: bigint }>();
  const busy = loading || pending;

  async function prepare() {
    if (busy) return;
    setLoading(true);
    setError("");
    try {
      const spec = raw
        ? native.parseNativeSpec(json)
        : (
            await buildTerms(pub, d, form, {
              supply: native.uintText(supply),
              maxUnits: native.uintText(limit),
              consumable,
              valuePerUnit: amount(cost),
              deadline: deadline ? BigInt(Math.floor(new Date(deadline).getTime() / 1000)) : 0n,
            })
          ).spec;
      if (listing && spec.policy !== zeroAddress)
        throw new Error("Create first and read the policy deductions before listing.");
      const floor = listing ? amount(price) : 0n;
      if (listing && !floor)
        throw new Error("Use a positive price or create first to review a zero-minimum listing separately.");
      const op: Issue["op"] = {
        kind: listing ? "createAndAsk" : "create",
        spec,
        owner: validAddress(owner),
        price: floor,
        minNet: floor,
      };
      if (listing && op.owner.toLowerCase() !== account!.toLowerCase())
        throw new Error("Only list for your own wallet. Issue to another holder without a listing.");
      const plan = await native.planNativeOperation(pub, d, account!, op);
      const sim = await native.simulateNative(pub, d, plan.call);
      setIssue({ op, gas: sim.estimatedGas, prepared: plan.call.blockNumber, simulated: sim.blockNumber });
      setAck(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Check the supplied terms.");
    } finally {
      setLoading(false);
    }
  }

  async function create() {
    if (!issue || busy) return;
    setError("");
    try {
      const receipt = await ctx.run(() => native.planNativeOperation(pub, d, account!, issue.op), "Create Action");
      const logs = parseEventLogs({ abi: eventAbi, eventName: "Created", logs: receipt.logs });
      const created = logs.find(
        (l) =>
          l.address.toLowerCase() === d.market.toLowerCase() &&
          l.args.issuer.toLowerCase() === account!.toLowerCase() &&
          l.args.owner.toLowerCase() === issue.op.owner.toLowerCase(),
      );
      setCreated({ id: created?.args.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the Action.");
    }
  }

  return (
    <section className={styles.editor}>
      <div className={styles.kicker}>Market · V1</div>
      <h1>Create an Action</h1>
      {created ? (
        <>
          <p role="status">Transaction confirmed. Verify the terms before granting the Action permission.</p>
          <Button size="medium" href={created.id ? "/action/" + String(created.id) : "/yours"}>
            {created.id ? "View Action" : "View yours"}
          </Button>
        </>
      ) : issue ? (
        <>
          <h2>Review permanent terms</h2>
          <Invocation spec={issue.op.spec} signature={raw ? "" : form.signature} />
          <Terms spec={issue.op.spec} />
          <dl className={styles.list}>
            <dt>Initial holder</dt>
            <dd>{issue.op.owner}</dd>
            {listing && (
              <>
                <dt>Listing</dt>
                <dd>
                  All units at {eth(issue.op.price)} each. Minimum {eth(issue.op.minNet)} each.
                </dd>
              </>
            )}
            {listing && (
              <>
                <dt>Gross</dt>
                <dd>{eth(issue.op.spec.supply * issue.op.price)}</dd>
                <dt>Deductions</dt>
                <dd>None</dd>
                <dt>Expected seller net</dt>
                <dd>{eth(issue.op.spec.supply * issue.op.price)}</dd>
              </>
            )}
            <dt>Prepared at block</dt>
            <dd>{String(issue.prepared)}</dd>
            <dt>Simulation passed at</dt>
            <dd>Block {String(issue.simulated)}</dd>
            <dt>You send</dt>
            <dd>0 ETH before gas</dd>
            <dt>Estimated gas</dt>
            <dd>{String(issue.gas)}</dd>
          </dl>
          {issue.op.spec.deadline > 0n && (
            <label className={styles.check}>
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} disabled={busy} />I
              understand expiry gives no refund. Without independent recovery I accept that assets held by this
              Action can be locked forever.
            </label>
          )}
          <div className={styles.actions}>
            <Button
              variant="secondary"
              size="medium"
              disabled={busy}
              onClick={() => {
                setIssue(undefined);
                setError("");
              }}
            >
              Back
            </Button>
            <Button
              disabled={busy || (!!issue.op.spec.deadline && !ack)}
              size="medium"
              busy={busy}
              onClick={create}
            >
              Create Action
            </Button>
          </div>
        </>
      ) : (
        <>
          <p>
            Define a single call from a permanent address. Your target must grant permission separately. For NFT
            custody, <a href="/sell">list an NFT</a>.
          </p>
          <label>
            Definition
            <select
              disabled={busy}
              value={raw ? "json" : "function"}
              onChange={(e) => {
                setRaw(e.target.value === "json");
                setError("");
              }}
            >
              <option value="function">Solidity function</option>
              <option value="json">Complete specification (JSON)</option>
            </select>
          </label>
          <label>
            Initial holder
            <input value={owner} onChange={(e) => setOwner(e.target.value)} disabled={busy} />
          </label>
          {!raw && (
            <>
              <div className={styles.fields}>
                <label>
                  Supply
                  <input
                    disabled={busy}
                    inputMode="numeric"
                    value={supply}
                    onChange={(e) => setSupply(e.target.value)}
                  />
                </label>
                <label>
                  Maximum per call
                  <input
                    disabled={busy}
                    inputMode="numeric"
                    value={limit}
                    onChange={(e) => setLimit(e.target.value)}
                  />
                </label>
              </div>
              <label>
                Use
                <select
                  disabled={busy}
                  value={consumable ? "once" : "repeat"}
                  onChange={(e) => setConsumable(e.target.value === "once")}
                >
                  <option value="once">Consume units on use</option>
                  <option value="repeat">Reusable units</option>
                </select>
              </label>
              <div className={styles.fields}>
                <label>
                  Cost per unit used (ETH)
                  <input
                    disabled={busy}
                    inputMode="decimal"
                    value={cost}
                    onChange={(e) => setCost(e.target.value)}
                  />
                </label>
                <label>
                  Expiry (optional, local time)
                  <input
                    disabled={busy}
                    type="datetime-local"
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                  />
                </label>
              </div>
            </>
          )}
          <label className={styles.check}>
            <input
              disabled={busy}
              type="checkbox"
              checked={listing}
              onChange={(e) => setListing(e.target.checked)}
            />
            List all units at creation
          </label>
          {listing && (
            <label>
              Price per unit (ETH)
              <input
                disabled={busy}
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </label>
          )}
          {raw ? (
            <>
              <label>
                V1 specification
                <textarea
                  rows={12}
                  spellCheck={false}
                  disabled={busy}
                  value={json}
                  onChange={(e) => setJson(e.target.value)}
                />
              </label>
              <p>
                Encode integers as strings except word sources. Include all terms, code hashes and policy data.
              </p>
              <Button size="medium" disabled={busy} onClick={prepare}>
                Build terms
              </Button>
            </>
          ) : (
            <CreationForm customTerms form={form} available busy={busy} change={change} build={prepare} />
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
