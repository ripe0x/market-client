"use client";

import { rehearsal } from "@/lib/mainnet";

import { useState } from "react";
import { parseAbi, parseEventLogs, zeroAddress } from "viem";
import { native } from "@market/protocol";
import { Button } from "@/components/ui";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useAccount } from "wagmi";
import { marketPath } from "@/lib/marketRelease";
import { declaration, supported } from "@/lib/actionInterface";
import { FunctionPicker, type Draft } from "./FunctionPicker";
import { DraftCall } from "./ActionCall";
import { buildTerms, emptyCreation, Invocation } from "@/app/native-preview/Invocation";
import { rpcMessage } from "@/lib/rpcError";
import { useMarket } from "./useMarket";
import { useActionTextSupport } from "./data";
import { amount, Deadline, eth, Terms, validAddress } from "./Trade";
import styles from "./Action.module.css";

const eventAbi = parseAbi([
  "event Created(uint256 indexed id,address indexed issuer,address indexed owner,bytes32 commitment)",
]);

type Issue = {
  op: Extract<native.NativeOperation, { kind: "create" | "createAndAsk" }>;
  account: string;
  gas: bigint;
  prepared: bigint;
  simulated: bigint;
};

export function Create() {
  const ctx = useMarket();
  const { openConnectModal } = useConnectModal();
  const { chainId } = useAccount();
  const { account, pub, d, pending } = ctx;
  const canName = useActionTextSupport(ctx);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [draft, change] = useState<Draft>({ ...emptyCreation, abi: "" });
  const [holder, setOwner] = useState<string>();
  const [surplus, setSurplus] = useState<string>();
  const owner = holder ?? account ?? "";
  const form = { ...draft, surplus: surplus ?? account ?? "" };
  const [raw, setRaw] = useState(false);
  const [json, setJson] = useState("");
  const [supply, setSupply] = useState("1");
  const [limit, setLimit] = useState("1");
  const [cost, setCost] = useState("0");
  const [deadline, setDeadline] = useState("");
  const deadlineSeconds = deadline ? new Date(deadline).getTime() / 1000 : 0;
  const deadlineUTC = Number.isFinite(deadlineSeconds) ? BigInt(Math.floor(deadlineSeconds)) : undefined;
  const [consumable, setConsumable] = useState(true);
  const [listing, setListing] = useState(false);
  const otherHolder = !!account && owner.trim().toLowerCase() !== account.toLowerCase();
  const [price, setPrice] = useState("");
  const [ack, setAck] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [review, setIssue] = useState<Issue>();
  const issue = review && review.account === account && chainId === d.chainId ? review : undefined;
  const issuingToSelf = issue && issue.op.owner.toLowerCase() === issue.account.toLowerCase();
  const [created, setCreated] = useState<{ id?: bigint }>();
  const busy = loading || pending;
  if (review && !issue) setIssue(undefined);

  async function prepare() {
    if (busy || !account || chainId !== d.chainId || (listing && otherHolder)) return;
    setLoading(true);
    setError("");
    try {
      const text = name || description ? { name, description } : undefined;
      if (text) native.validateActionText(text);
      if (!raw && deadline && (!deadlineUTC || deadlineUTC < 0n)) throw new Error("Check the expiry date.");
      const spec = raw
        ? native.parseNativeSpec(json)
        : (
            await buildTerms(pub, d, form, {
              supply: native.uintText(supply),
              maxUnits: native.uintText(limit),
              consumable,
              valuePerUnit: amount(cost),
              deadline: deadlineUTC ?? 0n,
            })
          ).spec;
      if (!raw && form.runtimeHash && spec.targetHash !== form.runtimeHash)
        throw new Error(
          "The contract code differs from the selected ABI. Check the target and choose the function again.",
        );
      if (listing && spec.policy !== zeroAddress)
        throw new Error("Create first and read the policy deductions before listing.");
      const floor = listing ? amount(price) : 0n;
      if (listing && !floor)
        throw new Error("Use a positive price or create first to review a zero-minimum listing separately.");
      const op: Issue["op"] = {
        kind: listing ? "createAndAsk" : "create",
        text,
        spec,
        owner: validAddress(owner),
        price: floor,
        minNet: floor,
      };
      if (listing && op.owner.toLowerCase() !== account.toLowerCase())
        throw new Error("Only list for your own wallet. Issue to another holder without a listing.");
      const plan = await native.planNativeOperation(pub, d, account, op);
      const sim = await native.simulateNative(pub, d, plan.call);
      setIssue({
        op,
        account,
        gas: sim.estimatedGas,
        prepared: plan.call.blockNumber,
        simulated: sim.blockNumber,
      });
      setAck(false);
    } catch (e) {
      setError(rpcMessage(e, "Check the supplied terms."));
    } finally {
      setLoading(false);
    }
  }

  async function create() {
    if (!issue || busy || !account) return;
    setError("");
    try {
      const receipt = await ctx.run(
        () => native.planNativeOperation(pub, d, account, issue.op),
        "Create Action",
      );
      const logs = parseEventLogs({ abi: eventAbi, eventName: "Created", logs: receipt.logs });
      const created = logs.find(
        (l) =>
          l.address.toLowerCase() === d.market.toLowerCase() &&
          l.args.issuer.toLowerCase() === account.toLowerCase() &&
          l.args.owner.toLowerCase() === issue.op.owner.toLowerCase(),
      );
      setCreated({ id: created?.args.id });
    } catch (e) {
      setError(rpcMessage(e, "Could not create the Action."));
    }
  }

  const editing = !issue && !created;
  return (
    <section className={styles.editor + (editing ? " " + styles.composer : "")}>
      <header className={styles.heading}>
        <h1>Create an Action</h1>
        {editing && raw && (
          <Button variant="text" disabled={busy} onClick={() => {
            setRaw(false);
            setError("");
          }}>
            Use function builder
          </Button>
        )}
      </header>
      {created ? (
        <>
          <p role="status">Transaction confirmed. Verify the terms before granting the Action permission.</p>
          {created.id && (
            <dl className={styles.list}>
              <dt>Action address</dt>
              <dd>{native.actionAddress(created.id)}</dd>
            </dl>
          )}
          <Button size="medium" href={marketPath(ctx.d, created.id ? "/action/" + String(created.id) : "/yours")}>
            {created.id ? "View Action" : "View yours"}
          </Button>
        </>
      ) : issue ? (
        <>
          <h2>Review permanent terms</h2>
          {issue.op.text && (
            <div className={styles.issuerText}>
              <strong><bdi>{issue.op.text.name}</bdi></strong>
              {issue.op.text.description && <p dir="auto">{issue.op.text.description}</p>}
            </div>
          )}
          <Invocation spec={issue.op.spec} signature={raw ? "" : form.signature} />
          <dl className={styles.list}>
            <dt>{listing ? "Issuer, holder and seller" : issuingToSelf ? "Issuer and holder" : "Issuer"}</dt>
            <dd>{issue.account}</dd>
            {!issuingToSelf && (
              <>
                <dt>Initial holder</dt>
                <dd>{issue.op.owner}</dd>
              </>
            )}
            <dt>Supply</dt>
            <dd>{String(issue.op.spec.supply)} {issue.op.spec.consumable ? "single-use" : "reusable"} · Up to {String(issue.op.spec.maxUnits)} per call</dd>
            <dt>Use cost</dt>
            <dd>{eth(issue.op.spec.valuePerUnit)} per unit</dd>
            <dt>Expires</dt>
            <dd>{issue.op.spec.deadline ? <Deadline deadline={issue.op.spec.deadline} /> : "Never"}</dd>
            <dt>Surplus recipient</dt>
            <dd>{issue.op.spec.surplusTo.toLowerCase() === issue.account.toLowerCase() ? "Your wallet" : issue.op.spec.surplusTo}</dd>
            {issue.op.spec.policy !== zeroAddress && (
              <>
                <dt>Policy</dt>
                <dd>{issue.op.spec.policy}</dd>
              </>
            )}
            {listing && (
              <>
                <dt>Listing</dt>
                <dd>All units at {eth(issue.op.price)} each. Minimum {eth(issue.op.minNet)} each.</dd>
                <dt>Seller proceeds</dt>
                <dd>{eth(issue.op.spec.supply * issue.op.price)} if all sell. No deductions.</dd>
              </>
            )}
            <dt>You send</dt>
            <dd>0 ETH before gas</dd>
          </dl>
          <details className={styles.disclosure}>
            <summary>Contract terms and simulation</summary>
            <Terms spec={issue.op.spec} />
            <dl className={styles.list}>
              <dt>Prepared at block</dt>
              <dd>{String(issue.prepared)}</dd>
              <dt>Simulation passed at</dt>
              <dd>Block {String(issue.simulated)}</dd>
              <dt>Estimated gas</dt>
              <dd>{String(issue.gas)}</dd>
            </dl>
          </details>
          {!issuingToSelf && (
            <p className={styles.hint}>
              This address gets every unit. You can’t take them back as issuer.
            </p>
          )}
          {issue.op.spec.deadline > 0n && (
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={ack}
                onChange={(e) => setAck(e.target.checked)}
                disabled={busy}
              />
              I understand expiry gives no refund. Without independent recovery I accept that assets held by
              this Action can be locked forever.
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
        <div className={styles.workspace} onChangeCapture={error ? () => setError("") : undefined}>
          <div className={styles.stack}>
            <div className={styles.group}>
              <h2>{raw ? "Specification" : "Contract"}</h2>
              {raw ? (
                <>
                  <label>
                    V1 specification
                    <textarea
                      rows={14}
                      spellCheck={false}
                      disabled={busy}
                      value={json}
                      onChange={(e) => setJson(e.target.value)}
                    />
                  </label>
                  <p>Use strings for integers except word sources. Include code hashes and policy data.</p>
                </>
              ) : (
                <FunctionPicker form={form} change={change} busy={busy} onRaw={() => {
                  setRaw(true);
                  setError("");
                }} />
              )}
            </div>
            {canName.data && (
              <div className={styles.group}>
                <h2>Name and description</h2>
                <p className={styles.hint}>Optional. This text stays onchain and can’t be edited.</p>
                <label>
                  Action name
                  <input
                    dir="auto"
                    value={name}
                    disabled={busy}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="What can the holder do?"
                  />
                  {name && <span>{native.textBytes(name)} / {native.actionTextLimits.name} bytes</span>}
                </label>
                <label>
                  Description
                  <textarea
                    dir="auto"
                    rows={2}
                    className={styles.prose}
                    value={description}
                    disabled={busy}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="What happens on use? Who receives what?"
                  />
                  {description && <span>{native.textBytes(description)} / {native.actionTextLimits.description} bytes</span>}
                </label>
              </div>
            )}
            {!raw && (
              <div className={styles.group}>
                <h2>Use</h2>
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
                  <label>
                    Unit behavior
                    <select
                      disabled={busy}
                      value={consumable ? "once" : "repeat"}
                      onChange={(e) => setConsumable(e.target.value === "once")}
                    >
                      <option value="once">Consume on use</option>
                      <option value="repeat">Reusable</option>
                    </select>
                  </label>
                  <label>
                    Cost per unit used (ETH)
                    <input
                      disabled={busy}
                      inputMode="decimal"
                      value={cost}
                      onChange={(e) => setCost(e.target.value)}
                    />
                  </label>
                </div>
                <details className={styles.disclosure}>
                  <summary>Set expiry</summary>
                  <label>
                    Expiry (optional, local time)
                    <input
                      disabled={busy}
                      type="datetime-local"
                      value={deadline}
                      onChange={(e) => setDeadline(e.target.value)}
                    />
                  </label>
                </details>
                {deadline && (
                  <p className={styles.hint}>
                    {deadlineUTC && deadlineUTC > 0n ? <Deadline deadline={deadlineUTC} /> : "Check the expiry date."}
                  </p>
                )}
              </div>
            )}
            <div className={styles.group}>
              <h2>Ownership</h2>
              <label>
                Initial holder
                <input
                  placeholder="Your wallet"
                  value={owner}
                  onChange={(e) => setOwner(e.target.value)}
                  disabled={busy}
                />
              </label>
              <p className={styles.hint}>
                {otherHolder
                  ? "This wallet gets every unit. As issuer, you can’t take them back."
                  : "Keep the units in your wallet to list them now."}
              </p>
              {!raw && (
                <details className={styles.disclosure}>
                  <summary>Surplus recipient · {surplus === undefined ? "Your wallet" : form.surplus || "Enter an address"}</summary>
                  <label>
                    Surplus recipient
                    <input
                      placeholder="Your wallet"
                      value={form.surplus}
                      onChange={(e) => setSurplus(e.target.value)}
                      disabled={busy}
                    />
                  </label>
                </details>
              )}
              <label className={styles.check}>
                <input
                  type="checkbox"
                  disabled={busy || (otherHolder && !listing)}
                  checked={listing}
                  onChange={(e) => setListing(e.target.checked)}
                />
                List all units at creation
              </label>
              {listing && otherHolder && <p role="alert">Only list for your own wallet. Uncheck the listing to issue to another holder.</p>}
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
            </div>
          </div>
          <aside className={styles.preview}>
            <h2>Preview</h2>
            {name && native.textBytes(name) <= native.actionTextLimits.name && <strong><bdi>{name}</bdi></strong>}
            {raw ? (
              <p>Build the terms to inspect the complete call.</p>
            ) : (
              <>
                <DraftCall form={form} />
                <dl className={styles.list}>
                  <dt>Supply</dt>
                  <dd>
                    {supply || "—"} {consumable ? "consumable" : "reusable"}
                  </dd>
                  <dt>Per call</dt>
                  <dd>Up to {limit || "—"}</dd>
                  <dt>Use cost</dt>
                  <dd>{cost || "—"} ETH per unit</dd>
                  {deadline && (
                    <>
                      <dt>Expires</dt>
                      <dd>{deadlineUTC !== undefined && deadlineUTC > 0n
                        ? <Deadline deadline={deadlineUTC} /> : "Check the expiry date"}</dd>
                    </>
                  )}
                  {listing && (
                    <>
                      <dt>Listing</dt>
                      <dd>{price || "—"} ETH per unit</dd>
                    </>
                  )}
                </dl>
              </>
            )}
            <p className={styles.hint}>
              The Action calls from its own address. Check the terms before giving it permission.
            </p>
            {listing && !otherHolder && <p>Any buyer can use the Action as soon as it has permission.</p>}
            {rehearsal ? <p>This fork is read only.</p> : !account ? (
              <Button size="medium" onClick={openConnectModal}>
                Connect wallet to review
              </Button>
            ) : chainId !== d.chainId ? (
              <p role="alert">Switch to the Market network to review.</p>
            ) : (
              <Button
                size="medium"
                busy={busy}
                disabled={
                  busy || (listing && otherHolder) || (raw ? !json.trim() : !supported(declaration(form.signature)) || !form.target)
                }
                onClick={prepare}
              >
                Build terms
              </Button>
            )}
            {error && <p role="alert">{error}</p>}
            <p className={styles.hint}>
              For NFT custody, <a href={marketPath(ctx.d, "/sell")}>list an NFT</a>.
            </p>
          </aside>
        </div>
      )}
      {!editing && error && <p role="alert">{error}</p>}
    </section>
  );
}
