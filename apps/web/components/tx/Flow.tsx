"use client";

import { useEffect, useRef } from "react";
import { useAccount } from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import type { ErrorContext } from "@market/protocol";
import { useTxFlow, type Step as FlowStep, type StepState as FlowStepState, type ExecutionMode } from "@/data/txflow";
import { Button, StepList, type Step as UiStep, type StepState as UiStepState } from "@/components/ui";
import { ErrorNote, TxStatus, type TxPhase } from "@/components/screens";
import { useTradingGuard } from "@/components/app/Trading";
import { EXPLORER } from "@/lib/deployment";
import styles from "./Flow.module.css";

export type Flow = ReturnType<typeof useTxFlow>;

const mapState = (s: FlowStepState, current: boolean): UiStepState =>
  s === "done" ? "done" : s === "failed" ? "failed" : s === "wallet" || s === "pending" || current ? "active" : "todo";

/** Bind a flow's steps to my StepList + a CTA button. The form renders `uiSteps` in place and the
 * returned `button` drives it, so a reload resumes at the right step (PLAN.md §6). */
export function useFlowUi(flowSteps: FlowStep[], ctx: ErrorContext, mode: ExecutionMode = "auto") {
  const flow = useTxFlow(flowSteps, ctx, mode);
  const hash = flow.hashes[flow.hashes.length - 1];
  const finishing = flow.running && flow.states.length > 0 && flow.states.every((s) => s === "done");
  const uiSteps: UiStep[] = flowSteps.map((s, i) => {
    const st = flow.states[i] ?? "todo";
    const status =
      st === "wallet" ? "Confirm in wallet"
      : st === "pending" ? (EXPLORER && hash ? <a href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noopener noreferrer">Confirming ↗</a> : "Confirming")
      : finishing && i === flowSteps.length - 1 ? "Updating"
      : undefined;
    return { label: s.label, state: mapState(st, flow.current === i), status };
  });
  return { flow, uiSteps };
}

function phaseOf(flow: Flow): TxPhase | null {
  if (flow.error) return { kind: "failed", message: flow.error };
  if (flow.note === "Cancelled in wallet.") return { kind: "rejected" };
  if (flow.done) return { kind: "confirmed" };
  if (flow.running) {
    const i = flow.current;
    const st = i == null ? undefined : flow.states[i];
    if (st === "pending") {
      const hash = flow.hashes[flow.hashes.length - 1];
      return { kind: "pending", txUrl: EXPLORER && hash ? `${EXPLORER}/tx/${hash}` : undefined };
    }
    // Confirmed on chain; the flow is waiting for the indexer before it finishes.
    if (st === "done") return { kind: "confirmed", note: "Updating…" };
    return { kind: "confirm" };
  }
  return null;
}

/** CTA + live status for a flow. Prompts connect when no wallet; disabled while running. */
export function FlowButton({
  flow,
  label,
  size = "desktop",
  onDone,
  disabled,
  stepsShowProgress,
}: {
  flow: Flow;
  label: string;
  size?: "mobile" | "desktop";
  onDone?: () => void;
  disabled?: boolean;
  /** The caller renders `uiSteps`, which carry the wallet and onchain states; only failures show here. */
  stepsShowProgress?: boolean;
}) {
  const { isConnected } = useAccount();
  const { openConnectModal } = useConnectModal();
  const fullPhase = phaseOf(flow);
  const phase = stepsShowProgress && fullPhase && fullPhase.kind !== "failed" && fullPhase.kind !== "rejected" ? null : fullPhase;
  // Every write goes through this button, so the deployment, code-hash and network checks live
  // here (PLAN.md §8.4): no CTA is offered against contracts that don't match the pinned build.
  const guard = useTradingGuard();

  // Once per completion: callers pass a fresh closure each render, and onDone often changes state.
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  useEffect(() => {
    if (flow.done) onDoneRef.current?.();
  }, [flow.done]);

  return (
    <div className={styles.wrap}>
      {guard.state === "checking" ? (
        <Button size={size} block disabled>Checking deployment</Button>
      ) : guard.state === "not_deployed" ? (
        <ErrorNote>{`Market isn't deployed on ${guard.chainName} yet.`}</ErrorNote>
      ) : guard.state === "mismatch" ? (
        <ErrorNote emphasis>The deployed contracts don't match the expected build, so trading is disabled.</ErrorNote>
      ) : guard.state === "wrong_network" ? (
        <Button size={size} block onClick={guard.switchChain}>
          {`Switch to ${guard.chainName}`}
        </Button>
      ) : !isConnected ? (
        <Button size={size} block onClick={openConnectModal}>
          Connect wallet
        </Button>
      ) : (
        <Button size={size} block onClick={flow.run} disabled={disabled || flow.running} busy={flow.running}>
          {flow.error ? "Try again" : label}
        </Button>
      )}
      {flow.note && flow.note !== "Cancelled in wallet." ? <p>{flow.note}</p> : null}
      {phase && (
        <div className={styles.status}>
          <TxStatus phase={phase} />
        </div>
      )}
    </div>
  );
}

/** Status line only (no button), for in-row flows like Positions actions. */
export function FlowStatus({ flow }: { flow: Flow }) {
  const phase = phaseOf(flow);
  return phase ? <TxStatus phase={phase} /> : null;
}
