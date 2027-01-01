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
import { FunctionPicker, PasteAbi, type Draft } from "./FunctionPicker";
import { ShareListing } from "./ShareListing";
import { ActionCall, DraftCall } from "./ActionCall";
import { buildTerms, emptyCreation, Invocation } from "@/app/native-preview/Invocation";
import { rpcMessage } from "@/lib/rpcError";
import { useMarket } from "./useMarket";
import { amount as amountOf } from "./listing";
import { useActionTextSupport } from "./data";
import { amount, Deadline, eth, Terms, validAddress } from "./Trade";
import styles from "./Action.module.css";

const eventAbi = parseAbi([
  "event Created(uint256 indexed id,address indexed issuer,address indexed owner,bytes32 commitment)",
]);

type Issue = {
  op: Extract<native.NativeOperation, { kind: "create" | "createAndAsk" }>;
  account: string;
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
      if (!raw && deadline && (!deadlineUTC || deadlineUTC < 0n)) throw new Error("Enter a valid expiry date.");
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
          "This contract changed since you chose the function. Choose it again.",
        );
      if (list && spec.policy !== zeroAddress)
        throw new Error("Actions with a policy can’t be listed here. Choose Set up first, then list from Sell to see the deductions.");
      const floor = list ? amount(price) : 0n;
      if (list && !floor)
        throw new Error("Enter a price above zero, or choose Set up first.");
      const op: Issue["op"] = {
        kind: list ? "createAndAsk" : "create",
        text,
        spec,
        owner: validAddress(owner),
        price: floor,
        minNet: floor,
      };
      if (list && op.owner.toLowerCase() !== account.toLowerCase())
        throw new Error("To give this to another wallet, choose Set up first.");
      const plan = await native.planNativeOperation(pub, d, account, op);
      const sim = await native.simulateNative(pub, d, plan.call);
      const use = await native.testNativeUse(pub, {
        create: plan.call, id: BigInt(sim.result), owner: op.owner, spec, blockNumber: sim.blockNumber,
      });
      setIssue({
        op,
        account,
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
              {!listed && issuingToSelf && <p>If it needs permission or assets, give them to this address before you list it.</p>}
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
            <p>Couldn’t identify the Action. Check <a href={marketPath(ctx.d, "/account")}>your account</a> before trying again.</p>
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
          <p>This can’t be edited later.</p>
          <ActionCall spec={issue.op.spec} signature={raw ? "" : form.signature} origin="" withdrawal={false} />
          <dl className={styles.list}>
            {!issuingToSelf && <><dt>Goes to</dt><dd>{issue.op.owner}</dd></>}
            <dt>Quantity</dt>
            <dd>{String(issue.op.spec.supply)} · {issue.op.spec.consumable ? "Single use" : "Reusable"}
              {issue.op.spec.maxUnits > 1n && " · Up to " + issue.op.spec.maxUnits + " at once"}</dd>
            {listed && <><dt>Price</dt><dd>{eth(issue.op.price)}{issue.op.spec.supply > 1n && " each"}</dd></>}
            {issue.op.spec.valuePerUnit > 0n && (
              <><dt>Cost to use</dt><dd>{eth(issue.op.spec.valuePerUnit)}{issue.op.spec.supply > 1n && " each"}, paid by the buyer</dd></>
            )}
            {issue.op.spec.deadline > 0n && <><dt>Expires</dt><dd><Deadline deadline={issue.op.spec.deadline} /></dd></>}
            {issue.op.spec.surplusTo.toLowerCase() !== issue.account.toLowerCase() &&
              <><dt>Leftover ETH goes to</dt><dd>{issue.op.spec.surplusTo}</dd></>}
            {issue.op.spec.policy !== zeroAddress && <><dt>Policy</dt><dd>{issue.op.spec.policy}</dd></>}
          </dl>
          <details className={styles.disclosure} open={raw}>
            <summary>Technical details</summary>
            <Invocation spec={issue.op.spec} signature={raw ? "" : form.signature} />
            <Terms spec={issue.op.spec} />
          </details>
          {issue.use !== "works" && (
            <p role="alert">
              {issue.use === "unknown" ? "Couldn’t test this call. Edit and review again, or continue without a test."
                : fails === "samples"
                  ? "This call failed with the " + (issue.op.spec.maxNumber === maxUint256 ? "lowest number" : "lowest and highest numbers") +
                    " a buyer can choose. Others may work. If the contract has to give this Action permission or assets first, create it without listing."
                : listed ? "This call currently fails, so buyers couldn’t use it. If the contract has to give this Action permission or assets first, create it without listing."
                : "This call currently fails, so this Action can’t be used yet."}
            </p>
          )}
          {listed && issue.op.spec.supply > 1n && <p>All units go on sale immediately.</p>}
          {!issuingToSelf && (
            <p className={styles.hint}>
              This wallet gets every unit. You can’t take them back.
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
              I understand that after it expires, there are no refunds, and anything still held by this Action
              can be locked forever.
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
              Edit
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
              <h2>{raw ? "Raw specification" : "Contract"}</h2>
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
                    Specification JSON
                    <textarea
                      rows={14}
                      spellCheck={false}
                      disabled={busy}
                      value={json}
                      onChange={(e) => setJson(e.target.value)}
                    />
                  </label>
                  <p>Write integers as strings, except word sources. Include code hashes and policy data.</p>
                </>
              ) : (
                <FunctionPicker form={form} change={change} busy={busy} />
              )}
            </div>
            <div className={styles.group}>
              <h2>Sale</h2>
              <fieldset className={styles.choice} disabled={busy}>
                <legend>When does it go on sale?</legend>
                <label className={styles.check}>
                  <input type="radio" name="sale" checked={listing} onChange={() => { setOwner(undefined); setListing(true); }} />
                  List now
                </label>
                <label className={styles.check}>
                  <input type="radio" name="sale" checked={!listing} onChange={() => { setOwner(undefined); setListing(false); }} />
                  Set up first
                </label>
              </fieldset>
              {!listing && !otherHolder && (
                <p className={styles.hint}>For Actions that need permission or assets before they work. List it from Sell when it’s ready.</p>
              )}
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
              {!listing && (
                <>
                  <label>
                    Who gets it?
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
              <details className={styles.disclosure}>
                <summary>Advanced settings</summary>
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
                      Leftover ETH goes to
                      <input
                        placeholder="Your wallet"
                        value={form.surplus}
                        onChange={(e) => setSurplus(e.target.value)}
                        disabled={busy}
                      />
                    </label>
                  </>
                )}
                {!raw && (
                  <>
                    <PasteAbi form={form} change={change} busy={busy} />
                    <Button variant="text" disabled={busy} onClick={() => {
                      setRaw(true);
                      setError("");
                    }}>Raw specification</Button>
                  </>
                )}
              </details>
            </div>
          </div>
          <aside className={styles.preview}>
            <h2>Preview</h2>
            {name && native.textBytes(name) <= native.actionTextLimits.name && <strong><bdi>{name}</bdi></strong>}
            {!raw && (
              <>
                <DraftCall form={form} />
                <dl className={styles.list}>
                  <dt>Quantity</dt>
                  <dd>{supply || "0"} · {consumable ? "Single use" : "Reusable"}</dd>
                  {listing && price && <><dt>Price</dt><dd>{price} ETH{supply !== "1" && " each"}</dd></>}
                  {!!amountOf(cost) && <><dt>Cost to use</dt><dd>{cost} ETH{supply !== "1" && " each"}</dd></>}
                  {deadline && (
                    <>
                      <dt>Expires</dt>
                      <dd>{deadlineUTC !== undefined && deadlineUTC > 0n
                        ? <Deadline deadline={deadlineUTC} /> : "Enter a valid date"}</dd>
                    </>
                  )}
                </dl>
              </>
            )}
            {rehearsal ? <p>This fork is read only.</p> : !account ? (
              <Button size="medium" onClick={openConnectModal}>
                Connect wallet to review
              </Button>
            ) : chainId !== d.chainId ? (
              <p role="alert">Switch networks in your wallet to review.</p>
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
