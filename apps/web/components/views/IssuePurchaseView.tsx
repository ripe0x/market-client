"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { useRouter } from "next/navigation";
import { getAddress, isAddress, parseEther, type Address } from "viem";
import type { ApiCollection } from "@market/protocol";
import { Button, StepList } from "@/components/ui";
import { ErrorNote } from "@/components/screens";
import { FlowButton, useFlowUi } from "@/components/tx/Flow";
import { useIndexer, useApi } from "@/data/hooks";
import { paths } from "@/data/indexer";
import { issuanceSteps, purchaseDraftKey, type PurchaseDraft } from "@/data/purchasesFlows";
import { createdOrder } from "@/data/flows";
import { IS_ACTIONS } from "@/lib/deployment";
import { holdingCollections } from "@/lib/env";
import type { ExecutionMode } from "@/data/txflow";
import styles from "./Rights.module.css";

type Form = { nft: string; tokenId: string; priceEth: string; deadline: string; maxRoyaltyBps: number };
const fresh = (): Form => ({ nft: "", tokenId: "", priceEth: "", deadline: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16), maxRoyaltyBps: 1000 });

export function IssuePurchaseView() {
  const router = useRouter();
  const { address } = useAccount();
  const [form, setForm] = useState<Form>(fresh);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [mode, setMode] = useState<ExecutionMode>("staged");
  const key = address ? purchaseDraftKey(address) : null;
  const collections = useIndexer<ApiCollection[]>(paths.collections({})).data ?? [];
  const owned = useApi<{ nft: Address; tokenId: string; collectionName?: string }[]>(address && holdingCollections(collections).length ? `/api/nfts/owned?owner=${address}&${holdingCollections(collections).slice(0, 50).map((a) => `collection=${a}`).join("&")}` : null);
  useEffect(() => {
    if (!key) return;
    let restored = fresh();
    try { const raw = localStorage.getItem(key); if (raw) restored = { ...restored, ...JSON.parse(raw) }; } catch {}
    setForm(restored); setLoaded(key);
  }, [key]);
  useEffect(() => { if (key && loaded === key) localStorage.setItem(key, JSON.stringify(form)); }, [key, loaded, form]);
  let draft: PurchaseDraft | null = null;
  try {
    if (Number.isInteger(form.maxRoyaltyBps) && form.maxRoyaltyBps >= 0 && form.maxRoyaltyBps <= 10000 && isAddress(form.nft) && /^\d{1,78}$/.test(form.tokenId) && form.priceEth.trim() !== "" && parseEther(form.priceEth) >= 0n && Number.isFinite(Date.parse(form.deadline)))
      draft = { nft: getAddress(form.nft), tokenId: form.tokenId, price: parseEther(form.priceEth).toString(), deadline: BigInt(Math.floor(Date.parse(`${form.deadline}Z`) / 1000)).toString(), maxRoyaltyBps: form.maxRoyaltyBps };
  } catch {}
  const serialized = draft ? JSON.stringify(draft) : null;
  const steps = useMemo(() => serialized ? issuanceSteps(JSON.parse(serialized)) : [], [serialized]);
  const { flow, uiSteps } = useFlowUi(steps, { kind: "covered" }, mode);
  const frozen = flow.running || flow.states[0] === "done";
  const field = (name: keyof Form, value: string | number) => setForm(f => ({ ...f, [name]: value }));
  return <>
    <header className={styles.header}><Link href="/purchases">← Fixed-price purchases</Link><h1>New fixed-price purchase</h1><p>Commit an nft to a fixed price. The owner can sell the purchase or pay that price before the deadline to receive the nft.</p></header>
    {!IS_ACTIONS ? <ErrorNote>This release doesn&apos;t support fixed-price purchases.</ErrorNote> : !address ? <ErrorNote>Connect your wallet to create a purchase.</ErrorNote> : <div className={styles.layout}>
      <div className={styles.main}>
        <label className={styles.label}>Owned nft<select aria-label="Owned nft" disabled={frozen} value="" onChange={e => { const [nft = "", tokenId = ""] = e.target.value.split(":"); setForm(f => ({ ...f, nft, tokenId })); }}><option value="">Choose an owned nft, or enter its address below</option>{owned.data?.map(n => <option key={`${n.nft}:${n.tokenId}`} value={`${n.nft}:${n.tokenId}`}>{n.collectionName ?? n.nft} #{n.tokenId}</option>)}</select></label>
        <label className={styles.label}>Collection address<input aria-label="nft collection address" value={form.nft} disabled={frozen} onChange={e => field("nft", e.target.value)} /></label>
        <label className={styles.label}>Token id<input aria-label="nft token id" inputMode="numeric" value={form.tokenId} disabled={frozen} onChange={e => field("tokenId", e.target.value)} /></label>
        <label className={styles.label}>Price in eth<input aria-label="Price in eth" inputMode="decimal" value={form.priceEth} disabled={frozen} onChange={e => field("priceEth", e.target.value)} /></label>
        <label className={styles.label}>Deadline (UTC)<input aria-label="Deadline" type="datetime-local" value={form.deadline} disabled={frozen} onChange={e => field("deadline", e.target.value)} /></label>
        <label className={styles.label}>Maximum royalty<select aria-label="Maximum royalty" disabled={frozen} value={form.maxRoyaltyBps} onChange={e => field("maxRoyaltyBps", Number(e.target.value))}>{[0, 250, 500, 750, 1000, 10000].map(n => <option key={n} value={n}>{n / 100}%</option>)}</select></label>
      </div>
      <div className={styles.panel}><h2>Commitment</h2><p className={styles.note}>You can&apos;t withdraw the nft through Market while the purchase is live. Cancelling it, or expiry, returns the collateral to you. The nft collection&apos;s own rules can still affect delivery.</p><p className={styles.mono}>Issuer and residual beneficiary<br />{address}</p>
        <div className={styles.mode}><label><input type="radio" name="issuanceMode" checked={mode === "staged"} onChange={() => setMode("staged")} disabled={flow.running} />Separate transactions</label><label><input type="radio" name="issuanceMode" checked={mode === "atomic"} onChange={() => setMode("atomic")} disabled={flow.running} />Atomic wallet batch</label></div>
        <p className={styles.note}>{mode === "staged" ? "Allow purchases from this collection once, then create in one transaction." : "Your wallet must execute all calls atomically. If preparation fails, nothing is sent. This flow won't switch to separate transactions automatically."}</p>
        <StepList steps={uiSteps} />
        <FlowButton flow={flow} label="Create purchase" disabled={!draft || loaded !== key || !steps.length} onDone={() => { if (key) localStorage.removeItem(key); const order = address ? createdOrder(flow.receipts, address) : null; if (order) router.push(`/purchases/${order}`); }} />
        {frozen && !flow.running ? <Button variant="text" onClick={() => { setForm(fresh()); flow.reset(); }}>Start another purchase</Button> : null}
      </div>
    </div>}
  </>;
}
