"use client";

import { rehearsal } from "@/lib/mainnet";

import { useEffect, useRef, useState } from "react";
import { maxUint256, parseAbi, parseEventLogs, zeroAddress } from "viem";
import { native } from "@market/protocol";
import { Button } from "@/components/ui";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useAccount } from "wagmi";
import { marketPath } from "@/lib/marketRelease";
import { declaration, supported } from "@/lib/actionInterface";
import { FunctionPicker, type Draft } from "./FunctionPicker";
import { ShareListing } from "./ShareListing";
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
  use: Awaited<ReturnType<typeof native.testNativeUse>>;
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
  const [listing, setListing] = useState(true);
  const owner = (listing ? account : holder ?? account) ?? "";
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
  const otherHolder = !!account && owner.trim().toLowerCase() !== account.toLowerCase();
  const [price, setPrice] = useState("");
  const [ack, setAck] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [review, setIssue] = useState<Issue>();
  const issue = review && review.account === account && chainId === d.chainId ? review : undefined;
  // The reviewed operation decides what the review says and submits, never the form behind it.
  const listed = issue ? issue.op.kind === "createAndAsk" : listing;
  // A chosen number can have valid values that no sample hits. Only a call without one certainly fails.
  const fails = issue?.use === "fails" && (issue.op.spec.minNumber === issue.op.spec.maxNumber ? "always" : "samples");
  const issuingToSelf = issue && issue.op.owner.toLowerCase() === issue.account.toLowerCase();
  const [created, setCreated] = useState<{ id?: bigint }>();
  const busy = loading || pending;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (issue || created) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: "start" });
    }
  }, [issue, created]);
  if (review && !issue) setIssue(undefined);

  async function prepare(list = listing) {
    if (busy || !account || chainId !== d.chainId || (list && otherHolder)) return;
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
      if (list && spec.policy !== zeroAddress)
        throw new Error("Choose Create without listing under Advanced settings. Review policy deductions before you list.");
      const floor = list ? amount(price) : 0n;
      if (list && !floor)
        throw new Error("Enter a price above zero or choose Create without listing under Advanced settings.");
      const op: Issue["op"] = {
        kind: list ? "createAndAsk" : "create",
        text,
        spec,
        owner: validAddress(owner),
        price: floor,
        minNet: floor,
      };
      if (list && op.owner.toLowerCase() !== account.toLowerCase())
        throw new Error("Only list for your own wallet. Issue to another holder without a listing.");
      const plan = await native.planNativeOperation(pub, d, account, op);
      const sim = await native.simulateNative(pub, d, plan.call);
      const use = await native.testNativeUse(pub, {
        create: plan.call, id: BigInt(sim.result), owner: op.owner, spec, blockNumber: sim.blockNumber,
      });
      setIssue({
        op,
        account,
        gas: sim.estimatedGas,
        prepared: plan.call.blockNumber,
        simulated: sim.blockNumber,
        use,
      });
      setAck(false);
    } catch (e) {
      setError(rpcMessage(e, "Couldn’t check these terms."));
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
        issue.op.kind === "createAndAsk" ? "List Action" : "Create Action",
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
      setError(rpcMessage(e, "Couldn’t create the Action."));
    }
  }

  const editing = !issue && !created;
  return (
    <section className={styles.editor + (editing ? " " + styles.composer : "")}>
      {created ? (
        <>
          <h1 ref={heading} tabIndex={-1}>{!created.id ? "Transaction confirmed" : listed ? "Action listed" : "Action created"}</h1>
          {created.id ? (
            <>
              <p>{!listed && "Unlisted. "}Verify the terms before granting permissions or transferring assets.</p>
              <dl className={styles.list}>
                <dt>Action address</dt>
                <dd>{native.actionAddress(created.id)}</dd>
              </dl>
              <div className={styles.actions}>
                <Button size="medium" href={marketPath(ctx.d, "/action/" + String(created.id))}>
                  {listed ? "View listing" : "View Action"}
                </Button>
                {listed && <ShareListing id={created.id} />}
              </div>
            </>
          ) : (
            <p>Couldn’t identify the Action. Check <a href={marketPath(ctx.d, "/yours")}>Yours</a> before trying again.</p>
          )}
        </>
      ) : issue ? (
        <>
          <h1 ref={heading} tabIndex={-1}>{listed ? "Review listing" : "Review Action"}</h1>
          {issue.op.text && (
            <div className={styles.issuerText}>
              <strong><bdi>{issue.op.text.name}</bdi></strong>
              {issue.op.text.description && <p dir="auto">{issue.op.text.description}</p>}
            </div>
          )}
          <p>The contract call, usage terms and any published text are permanent.</p>
          <Invocation spec={issue.op.spec} signature={raw ? "" : form.signature} />
          <dl className={styles.list}>
            <dt>{listed ? "Issuer, holder and seller" : issuingToSelf ? "Issuer and holder" : "Issuer"}</dt>
            <dd>{issue.account}</dd>
            {!issuingToSelf && (
              <>
                <dt>Initial holder</dt>
                <dd>{issue.op.owner}</dd>
              </>
            )}
            <dt>Quantity</dt>
            <dd>{String(issue.op.spec.supply)} {issue.op.spec.consumable ? "single-use" : "reusable"} · Up to {String(issue.op.spec.maxUnits)} per call</dd>
            <dt>Cost to use</dt>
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
            {listed && (
              <>
                <dt>Listing</dt>
                <dd>All units at {eth(issue.op.price)} each. Minimum {eth(issue.op.minNet)} each.</dd>
                <dt>Buy and use</dt>
                <dd>{eth(issue.op.price + issue.op.spec.valuePerUnit)} per unit before gas</dd>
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
              <dt>Creation simulated at</dt>
              <dd>Block {String(issue.simulated)}</dd>
              <dt>Estimated gas</dt>
              <dd>{String(issue.gas)}</dd>
            </dl>
          </details>
          {issue.use !== "works" && (
            <p role="alert">
              {issue.use === "unknown" ? "Couldn’t test this call. Go back and review again, or continue without a test."
                : fails === "samples"
                  ? "This call failed with the " + (issue.op.spec.maxNumber === maxUint256 ? "lowest number" : "lowest and highest numbers") +
                    " a buyer can choose. Others may work. If the contract has to give this Action permission or assets first, create it without listing."
                : listed ? "This call currently fails, so buyers couldn’t use it. If the contract has to give this Action permission or assets first, create it without listing."
                : "This call currently fails, so this Action can’t be used yet."}
            </p>
          )}
          {listed && <p>All units will be on sale immediately.</p>}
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
              variant={listed && fails === "always" ? "secondary" : "primary"}
              disabled={busy || (!!issue.op.spec.deadline && !ack)}
              size="medium"
              busy={busy}
              onClick={create}
            >
              {!listed ? "Create Action" : fails === "always" ? "List anyway" : "List Action"}
            </Button>
            {listed && fails && (
              <Button size="medium" variant={fails === "always" ? "primary" : "secondary"} disabled={busy} onClick={() => {
                setOwner(undefined);
                setListing(false);
                void prepare(false);
              }}>
                Create without listing
              </Button>
            )}
          </div>
        </>
      ) : (
        <div className={styles.workspace} onChangeCapture={error ? () => setError("") : undefined}>
          <div className={styles.stack}>
            {canName.data && (
              <div className={styles.group}>
                <h2>{listing ? "What can the buyer do?" : "What can the holder do?"}</h2>
                <p className={styles.hint}>Optional. This text stays onchain and can’t be edited.</p>
                <label>
                  Action name
                  <input
                    dir="auto"
                    value={name}
                    disabled={busy}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Print one for a friend"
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
            <div className={styles.group}>
              <h2>{raw ? "Specification" : "Contract"}</h2>
              {raw && (
                <Button variant="text" disabled={busy} onClick={() => {
                  setRaw(false);
                  setError("");
                }}>
                  Use function builder
                </Button>
              )}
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
            <div className={styles.group}>
              <h2>{listing ? "Pricing" : "Create without listing"}</h2>
              {listing && (
                <label>
                  Price per unit (ETH)
                  <input
                    disabled={busy}
                    inputMode="decimal"
                    placeholder="0.00"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                  />
                </label>
              )}
              {!raw && (
                <div className={styles.fields}>
                  <label>
                    Quantity
                    <input
                      disabled={busy}
                      inputMode="numeric"
                      value={supply}
                      onChange={(e) => setSupply(e.target.value)}
                    />
                  </label>
                  <label>
                    Cost to use per unit (ETH)
                    <input
                      disabled={busy}
                      inputMode="decimal"
                      value={cost}
                      onChange={(e) => setCost(e.target.value)}
                    />
                  </label>
                </div>
              )}
              <details className={styles.disclosure}>
                <summary>Advanced settings · {listing ? "Set up before listing" : "Listing and ownership"}</summary>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={!listing}
                    onChange={(e) => {
                      setOwner(undefined);
                      setListing(!e.target.checked);
                    }}
                  />
                  Create without listing
                </label>
                {!listing && !otherHolder && (
                  <p className={styles.hint}>Set up assets and permissions first, then list from Your Actions.</p>
                )}
                {!listing && (
                  <>
                    <label>
                      Initial holder
                      <input
                        placeholder="Your wallet"
                        value={owner}
                        onChange={(e) => setOwner(e.target.value)}
                        disabled={busy}
                      />
                    </label>
                    {otherHolder && <p>This wallet gets every unit. You can’t take them back or list them.</p>}
                  </>
                )}
                {!raw && (
                  <>
                    <div className={styles.fields}>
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
                        Usage
                        <select
                          disabled={busy}
                          value={consumable ? "once" : "repeat"}
                          onChange={(e) => setConsumable(e.target.value === "once")}
                        >
                          <option value="once">Single use</option>
                          <option value="repeat">Reusable</option>
                        </select>
                      </label>
                    </div>
                    <label>
                      Expiry (optional, local time)
                      <input
                        disabled={busy}
                        type="datetime-local"
                        value={deadline}
                        onChange={(e) => setDeadline(e.target.value)}
                      />
                    </label>
                    <label>
                      Surplus recipient
                      <input
                        placeholder="Your wallet"
                        value={form.surplus}
                        onChange={(e) => setSurplus(e.target.value)}
                        disabled={busy}
                      />
                    </label>
                  </>
                )}
              </details>
            </div>
          </div>
          <aside className={styles.preview}>
            <h2>Preview</h2>
            {name && native.textBytes(name) <= native.actionTextLimits.name && <strong><bdi>{name}</bdi></strong>}
            {raw ? (
              <p>Review to inspect the complete call.</p>
            ) : (
              <>
                <DraftCall form={form} />
                <dl className={styles.list}>
                  <dt>Quantity</dt>
                  <dd>
                    {supply || "—"} {consumable ? "single-use" : "reusable"}
                  </dd>
                  <dt>Per call</dt>
                  <dd>Up to {limit || "—"}</dd>
                  <dt>Cost to use</dt>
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
              The Action calls from its own address.
            </p>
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
                onClick={() => prepare()}
              >
                {listing ? "Review listing" : "Review Action"}
              </Button>
            )}
            {error && <p role="alert">{error}</p>}
          </aside>
        </div>
      )}
      {!editing && error && <p role="alert">{error}</p>}
    </section>
  );
}
