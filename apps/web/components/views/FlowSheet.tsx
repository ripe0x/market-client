"use client";

import { useState } from "react";
import type { ErrorContext } from "@market/protocol";
import { eth } from "@market/protocol";
import { Button, Sheet, StepList } from "@/components/ui";
import { useFlowUi, FlowButton } from "@/components/tx/Flow";
import type { Step as FlowStep } from "@/data/txflow";
import { parseEth } from "@/lib/listingConfig";
import styles from "./FlowSheet.module.css";

type Base = { title: string; ctaLabel: string; description?: React.ReactNode; ctx: ErrorContext; onClose: () => void; onDone?: () => void };

/** A flow with fixed `steps`, or an `amount` input whose value builds the steps (Add ETH, Set price). */
export type FlowSpec = Omit<Base, "onClose"> &
  ({ steps: FlowStep[]; amount?: undefined } | { steps?: undefined; amount: { suggested?: bigint; build: (v: bigint) => FlowStep[] } });

/** One sheet for every transaction (design pass 4I): steps, one status sentence, one button. When
 * it is done the sheet says so and closes on Done; the page then shows the next rung's primary. */
export function FlowSheet(props: FlowSpec & { onClose: () => void }) {
  const { title, ctaLabel, ctx, onClose, onDone, amount } = props;
  const [amt, setAmt] = useState(amount?.suggested !== undefined ? eth(amount.suggested, "up") : "");
  const [done, setDone] = useState(false);
  const steps = amount ? amount.build(parseEth(amt)) : (props.steps ?? []);
  const { flow, uiSteps } = useFlowUi(steps, ctx);

  return (
    <Sheet open title={title} onClose={onClose}>
      {props.description}
      {amount && !done && (
        <label className={styles.amountRow}>
          <span className={styles.muted}>Amount</span>
          <span className={styles.amountField}>
            <input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} aria-label="Amount in ETH" />
            <span className={styles.unit}>ETH</span>
          </span>
        </label>
      )}
      {uiSteps.length > 1 && <StepList steps={uiSteps} className={styles.steps} />}
      {done ? (
        <Button size="mobile" block onClick={onClose}>
          Done
        </Button>
      ) : (
        <FlowButton
          flow={flow}
          label={ctaLabel}
          size="mobile"
          disabled={!!amount && parseEth(amt) === 0n}
          onDone={() => {
            onDone?.();
            setDone(true);
          }}
        />
      )}
    </Sheet>
  );
}
