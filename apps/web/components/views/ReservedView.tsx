"use client";

// The local Artwork reserved-action example: issue a reserved palette/renderer change (approve the
// ReservedAction for the Artwork token, then create — one call that deploys, activates and has
// Artwork reserve the operation for the order's own address), inspect a reserved order, execute it
// with an allowed choice for the exact price. A reserved order lives at /o/[address], which uses it
// through ReservedUse; ending, withdrawing and releasing come from the order model.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { getAddress, isAddress, decodeAbiParameters, type Address, type Hex } from "viem";
import {
  eth, sameAddress, shortAddress, decodeReservedConfig, type ApiOrder,
} from "@market/protocol";
import { Button, KeyValueRows, StepList } from "@/components/ui";
import { OrderFrame } from "@/components/order";
import { ConnectWallet, Empty, Loading } from "@/components/screens";
import { useHead } from "@/data/hooks";
import { FlowButton, useFlowUi } from "@/components/tx/Flow";
import { FlowSheet } from "./FlowSheet";
import {
  ArtworkKind, allowedChoices, artworkIssuanceSteps, executeArtworkSteps, artworkColor, artworkRenderer,
  createdOrder,
} from "@/data/flows";
import type { Step } from "@/data/txflow";
import type { ExecutionMode } from "@/data/txflow";
import { DEPLOYMENT as d, IS_ACTIONS, ARTWORK } from "@/lib/deployment";
import { parseEth } from "@/lib/listingConfig";
import styles from "./Rights.module.css";

const KIND_LABEL = ["Palette", "Renderer"];
const parseEthSafe = parseEth;

/** Decode an Artwork operation `abi.encode(tokenId, kind, allowed)`. */
const decodeOperation = (op: Hex) => {
  const [tokenId, kind, allowed] = decodeAbiParameters([{ type: "uint256" }, { type: "uint8" }, { type: "uint256" }], op);
  return { tokenId, kind: Number(kind), allowed };
};

export function ReservedView() {
  const { address } = useAccount();
  const router = useRouter();
  const [lookup, setLookup] = useState("");

  // Issue form.
  const [tokenId, setTokenId] = useState("");
  const [kind, setKind] = useState<number>(ArtworkKind.Palette);
  const [choices, setChoices] = useState<number[]>([0, 1, 2, 3]);
  const [price, setPrice] = useState("0.1");
  const [targetValue, setTargetValue] = useState("0.05");
  const [deadlineH, setDeadlineH] = useState("24");
  const [ownerOnly, setOwnerOnly] = useState(false);
  const [mode, setMode] = useState<ExecutionMode>("staged");

  const allowed = useMemo(() => choices.reduce((m, c) => m | (1n << BigInt(c)), 0n), [choices]);
  const now = useHead();

  const valid = IS_ACTIONS && !!ARTWORK && !!address && /^\d+$/.test(tokenId) && allowed > 0n
    && parseEthSafe(price) >= parseEthSafe(targetValue) && parseEthSafe(targetValue) >= 0n && Number(deadlineH) > 0;

  // Anchor the deadline to the block at form-open so it stays stable while the form is open; it
  // follows the chain head until a flow starts.
  const [anchor, setAnchor] = useState(now);
  const deadline = anchor + BigInt(Math.floor(Number(deadlineH) * 3600));

  const steps = useMemo(
    () => (valid && ARTWORK && address)
      ? artworkIssuanceSteps({ artwork: ARTWORK, tokenId: BigInt(tokenId), kind, allowed, price: parseEthSafe(price), targetValue: parseEthSafe(targetValue), ownerOnly, deadline })
      : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [valid, ARTWORK, address, tokenId, kind, allowed.toString(), price, targetValue, ownerOnly, deadline.toString()],
  );
  const { flow, uiSteps } = useFlowUi(steps, { kind: "reserved" }, mode);
  useEffect(() => {
    if (!flow.running && !flow.done && now - anchor > 30n) setAnchor(now);
  }, [now, anchor, flow.running, flow.done]);

  if (!IS_ACTIONS) return <Empty title="Not available" note="This release has no reserved actions." />;
  if (!ARTWORK) return <Empty title="Not available" note="The Artwork example isn&apos;t configured for this deployment." />;

  return (
    <>
      <header className={styles.header}>
        <h1>Reserved actions</h1>
        <p>Offer one paid change to an Artwork NFT.</p>
      </header>
      <div className={styles.toolbar}>
        <input aria-label="Reserved order address" placeholder="Reserved order address" value={lookup} onChange={(e) => setLookup(e.target.value)} />
        {isAddress(lookup) ? <Button variant="text" href={`/o/${getAddress(lookup)}`}>Open the reserved action</Button> : null}
      </div>
      {!address ? <ConnectWallet to="issue a reserved action" /> : (
        <div className={styles.layout}>
          <div className={styles.main}>
            <label className={styles.label}>Artwork NFT<input aria-label="Artwork NFT number" inputMode="numeric" value={tokenId} onChange={(e) => setTokenId(e.target.value)} /></label>
            <label className={styles.label}>Change<select aria-label="Change kind" value={kind} onChange={(e) => setKind(Number(e.target.value))}><option value={ArtworkKind.Palette}>Palette</option><option value={ArtworkKind.Renderer}>Renderer</option></select></label>
            <fieldset className={styles.section}>
              <legend className={styles.label}>Options they can choose</legend>
              <div className={styles.actions}>
                {Array.from({ length: 8 }, (_, i) => (
                  <label key={i} className={styles.check}>
                    <input type="checkbox" checked={choices.includes(i)} onChange={(e) => setChoices((cs) => e.target.checked ? [...cs, i].sort((a, b) => a - b) : cs.filter((c) => c !== i))} />{i}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className={styles.label}>Price per use in ETH<input aria-label="Price in ETH" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
            <label className={styles.label}>Of which, sent to Artwork in ETH<input aria-label="Sent to Artwork" inputMode="decimal" value={targetValue} onChange={(e) => setTargetValue(e.target.value)} /></label>
            <label className={styles.label}>Expires in hours<input aria-label="Expires in hours" inputMode="numeric" value={deadlineH} onChange={(e) => setDeadlineH(e.target.value)} /></label>
            <label className={styles.check}><input type="checkbox" checked={ownerOnly} onChange={(e) => setOwnerOnly(e.target.checked)} />Only its owner can use it</label>
          </div>
          <OrderFrame noun="Reserved action" draft>
          <div className={styles.panel}>
            <h2>Reservation</h2>
            <KeyValueRows rows={[
              { key: "Each use pays", value: `${eth(parseEthSafe(price), "up")} ETH` },
              { key: "Sent to Artwork", value: `${eth(parseEthSafe(targetValue), "up")} ETH` },
              { key: "Credited to you", value: `${eth(parseEthSafe(price) - parseEthSafe(targetValue))} ETH` },
              { key: "Who can use it", value: ownerOnly ? "Its owner" : "Anyone" },
              { key: "Options", value: choices.join(", ") || "None" },
            ]} />
            <p className={styles.note}>{mode === "staged" ? "Two wallet confirmations." : "One wallet confirmation."}</p>
            <div className={styles.mode}>
              <label><input type="radio" name="reservedMode" checked={mode === "staged"} onChange={() => setMode("staged")} disabled={flow.running} />Separate transactions</label>
              <label><input type="radio" name="reservedMode" checked={mode === "atomic"} onChange={() => setMode("atomic")} disabled={flow.running} />Atomic wallet batch</label>
            </div>
            <StepList steps={uiSteps} />
            <FlowButton flow={flow} label="Create reserved action" disabled={!valid || !steps.length} onDone={() => { const order = address ? createdOrder(flow.receipts, address) : null; if (order) router.push(`/o/${order}`); }} />
          </div>
          </OrderFrame>
        </div>
      )}
    </>
  );
}


/**
 * The use panel of a live reserved action on /o (design pass 4H): choose one of the options the
 * target allows, then one primary names the change and its price. Artwork only exposes option
 * indexes, so they show as numbers (decision 5).
 */
export function ReservedUse({ order: o }: { order: ApiOrder }) {
  const pub = usePublicClient();
  const [choice, setChoice] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const cfg = decodeReservedConfig(o.config);
  const op = decodeOperation(cfg.operation as Hex);
  const isArtwork = !!ARTWORK && sameAddress(cfg.target, ARTWORK);
  const current = useQuery({
    queryKey: ["reserved-current", d.deploymentId, o.address],
    enabled: !!pub && isArtwork,
    refetchInterval: 12_000,
    queryFn: () => (op.kind === ArtworkKind.Palette ? artworkColor : artworkRenderer)(pub!, cfg.target, op.tokenId).catch(() => null),
  }).data;
  if (!isArtwork) return null;
  const kind = KIND_LABEL[op.kind] ?? "Option";
  const label = choice === null ? null : `Change to ${kind.toLowerCase()} ${choice} for ${eth(cfg.price, "up")} ETH`;
  return (
    <div className={styles.use}>
      <div className="label">Choose a {kind.toLowerCase()}</div>
      <div className={styles.options}>
        {allowedChoices(op.allowed).map((c) => (
          <button
            key={c}
            type="button"
            className={styles.option}
            aria-pressed={choice === c}
            aria-label={`${kind} ${c}`}
            onClick={() => setChoice(c)}
          >
            <b>{c}</b>
            <span>{choice === c ? "Selected" : current != null && Number(current) === c ? "Now" : ""}</span>
          </button>
        ))}
      </div>
      {label && (
        <Button size="desktop" block onClick={() => setOpen(true)}>
          {label}
        </Button>
      )}
      {open && label && choice !== null && (
        <FlowSheet title={label} ctaLabel={label} ctx={{ kind: "reserved" }} steps={executeArtworkSteps(o, choice, cfg.price)} onClose={() => setOpen(false)} />
      )}
    </div>
  );
}
