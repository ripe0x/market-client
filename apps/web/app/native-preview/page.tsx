"use client";

import { useState } from "react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount, usePublicClient } from "wagmi";
import { formatEther, getAddress, type PublicClient } from "viem";
import { native } from "@market/protocol";
import styles from "./preview.module.css";

type Mode="execute"|"buy"|"buyAndExecute";
type Simulation={quoteBlock:bigint;blockNumber:bigint;estimatedGas:bigint;result:string;account:string;value:bigint;gross?:bigint;net?:bigint;invocation?:string};
const json=(value:unknown)=>JSON.stringify(value,(_,v)=>typeof v==="bigint"?v.toString():v,2);
const expiry=(seconds:bigint)=>{
  if(seconds===0n)return "Perpetual";
  if(seconds>8_640_000_000_000n)return seconds.toString()+" Unix seconds";
  return new Date(Number(seconds)*1000).toISOString();
};

export default function NativePreview(){
  const pub=usePublicClient();
  const {address:account}=useAccount();
  const [id,setId]=useState("");
  const [quantity,setQuantity]=useState("1");
  const [useUnits,setUseUnits]=useState("1");
  const [number,setNumber]=useState("0");
  const [beneficiary,setBeneficiary]=useState("");
  const [mode,setMode]=useState<Mode>("execute");
  const [inspection,setInspection]=useState<native.NativeInspection|null>(null);
  const [simulation,setSimulation]=useState<Simulation|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  let deployment:native.NativeDeployment|undefined;
  let configError="";
  try{
    deployment=native.nativeDeployment(process.env.NEXT_PUBLIC_NATIVE_MARKET_CHAIN_ID,process.env.NEXT_PUBLIC_NATIVE_MARKET_ADDRESS,process.env.NEXT_PUBLIC_NATIVE_MARKET_RUNTIME_HASH);
  }catch(e){configError=e instanceof Error?e.message:"Native deployment is unavailable."}
  async function inspect(){
    if(!pub||!deployment)return;
    setBusy(true);setError("");setInspection(null);setSimulation(null);
    try{setInspection(await native.inspectNativeAction(pub as PublicClient,deployment,native.uintText(id),account));}
    catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{setBusy(false);}
  }
  async function simulate(){
    if(!pub||!deployment||!inspection||!account)return;
    setBusy(true);setError("");setSimulation(null);
    try{
      const actualId=native.uintText(id);
      if(actualId!==inspection.id)throw new Error("Inspect the selected action again.");
      const q=native.uintText(quantity), n=native.uintText(number);
      const recipient=getAddress(beneficiary.trim()||account);
      let plan;
      if(mode==="execute"){
        const x=await native.planNativeExecution(pub as PublicClient,deployment,{id:actualId,account,quantity:q,beneficiary:recipient,number:n});
        plan={call:x.call,invocation:x.invocation};
      }else{
        const [seller,order]=inspection.ask;
        if(order.orderId===0n||order.quantity<q)throw new Error("The displayed ask cannot fill that quantity. Inspect another action or refresh.");
        const combined=mode==="buyAndExecute"?{useUnits:native.uintText(useUnits),beneficiary:recipient,number:n}:{};
        plan=await native.planNativeBuy(pub as PublicClient,deployment,{id:actualId,account,seller,quantity:q,orderId:order.orderId,expectedGross:q*order.price,deadline:0n,...combined});
      }
      const result=await native.simulateNative(pub as PublicClient,deployment,plan.call);
      setSimulation({...result,quoteBlock:plan.call.blockNumber,account:plan.call.account,value:plan.call.value,gross:"gross" in plan?plan.gross:undefined,net:"net" in plan?plan.net:undefined,invocation:plan.invocation});
    }catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{setBusy(false);}
  }
  return <main className={styles.page}>
    <header className={styles.header}><div><p className={styles.eyebrow}>Market 1.0.0</p><h1>Action inspector</h1></div><ConnectButton/></header>
    <p>Inspect the immutable operation and simulate an exact transaction. This preview never signs or submits a transaction.</p>
    {configError?<p role="status" className={styles.notice}>{configError} Native Market requires an explicitly configured deployment identity.</p>:<p className={styles.mono}>Chain {deployment?.chainId} · {deployment?.market}</p>}
    <section className={styles.panel}>
      <label>Action ID or address<input value={id} onChange={e=>{setId(e.target.value);setSimulation(null);setInspection(null);}} placeholder="0x…" disabled={busy}/></label>
      <button disabled={busy||!deployment||!pub||!id.trim()} onClick={inspect}>{busy?"Reading…":"Inspect"}</button>
    </section>
    {inspection&&<>
      <section className={styles.panel}>
        <h2>Committed operation</h2>
        <dl className={styles.details}>
          <dt>Observed block</dt><dd>{inspection.blockNumber.toString()}</dd>
          <dt>Action</dt><dd>{inspection.action}</dd>
          <dt>Issuer</dt><dd>{inspection.issuer}</dd>
          <dt>Commitment</dt><dd>{inspection.commitment}</dd>
          <dt>Lifecycle</dt><dd>{inspection.live?"Live":"Not live"} · {inspection.spec.consumable?"Consumable":"Reusable"}</dd>
          <dt>Supply</dt><dd>{inspection.supply.toString()} of {inspection.spec.supply.toString()}</dd>
          <dt>Connected holder balance</dt><dd>{inspection.balance?.toString()??"Connect a wallet to read"}</dd>
          <dt>Target</dt><dd>{inspection.spec.target}</dd>
          <dt>Selector</dt><dd>{inspection.spec.selector}</dd>
          <dt>Backing check</dt><dd>{inspection.backing==="policy-check-passed"?"Required policy check passed at this block":inspection.backing==="unknown"?"External backing unknown":"Required check failed or was unavailable"}</dd>
          <dt>Reserve per unit</dt><dd>{formatEther(inspection.spec.backingPerUnit)} ETH</dd>
          <dt>Refund destination</dt><dd>{BigInt(inspection.spec.refundTo)===0n?"Holder at surrender or consumption":inspection.spec.refundTo}</dd>
          <dt>Expiry</dt><dd>{expiry(inspection.spec.deadline)}</dd>
          <dt>Surrender</dt><dd>{inspection.surrenderable?"Permitted by terms":"Not currently permitted"}</dd>
        </dl>
        <p>Canonical provenance and a passing policy check do not certify the target or its future behavior.</p>
        <details><summary>Complete immutable specification</summary><pre>{json(inspection.spec)}</pre></details>
      </section>
      <section className={styles.panel}>
        <h2>Native orders</h2>
        <dl className={styles.details}>
          <dt>Best gross ask</dt><dd>{inspection.ask[1].orderId===0n?"None":formatEther(inspection.ask[1].price)+" ETH per unit"}</dd>
          <dt>Ask quantity and ID</dt><dd>{inspection.ask[1].quantity.toString()} · {inspection.ask[1].orderId.toString()}</dd>
          <dt>Seller minimum per unit</dt><dd>{formatEther(inspection.ask[1].minNetPerUnit)} ETH</dd>
          <dt>Best funded gross bid</dt><dd>{inspection.bid[1].orderId===0n?"None":formatEther(inspection.bid[1].price)+" ETH per unit"}</dd>
          <dt>Bid quantity and ID</dt><dd>{inspection.bid[1].quantity.toString()} · {inspection.bid[1].orderId.toString()}</dd>
        </dl>
        <p>These are gross order records. They may not be fillable. Standing orders trade the permission in its current external state.</p>
      </section>
      <section className={styles.panel}>
        <h2>Simulate</h2>
        <label>Operation<select value={mode} onChange={e=>{setMode(e.target.value as Mode);setSimulation(null);}} disabled={busy}><option value="execute">Exercise owned units</option><option value="buy">Buy displayed ask</option><option value="buyAndExecute">Buy and exercise</option></select></label>
        <div className={styles.fields}>
          <label>Quantity<input value={quantity} onChange={e=>{setQuantity(e.target.value);setSimulation(null);}} inputMode="numeric" disabled={busy}/></label>
          {mode==="buyAndExecute"&&<label>Units to exercise<input value={useUnits} onChange={e=>{setUseUnits(e.target.value);setSimulation(null);}} inputMode="numeric" disabled={busy}/></label>}
          {mode!=="buy"&&<><label>Number input<input value={number} onChange={e=>{setNumber(e.target.value);setSimulation(null);}} inputMode="numeric" disabled={busy}/></label><label>Beneficiary<input value={beneficiary} onChange={e=>{setBeneficiary(e.target.value);setSimulation(null);}} placeholder={account??"Connected account"} disabled={busy}/></label></>}
        </div>
        <button onClick={simulate} disabled={busy||!account||!pub||!deployment||!inspection}>{busy?"Simulating…":account?"Simulate exact transaction":"Connect a wallet to simulate"}</button>
        {simulation&&<div className={styles.notice}><h3>Simulation succeeded</h3><dl className={styles.details}><dt>Account</dt><dd>{simulation.account}</dd><dt>Simulation block</dt><dd>{simulation.blockNumber.toString()}</dd><dt>Quote or preparation block</dt><dd>{simulation.quoteBlock.toString()}</dd><dt>Exact transaction ETH</dt><dd>{formatEther(simulation.value)} ETH</dd>{simulation.gross!==undefined&&<><dt>Purchase price</dt><dd>{formatEther(simulation.gross)} ETH</dd><dt>Quoted seller proceeds</dt><dd>{formatEther(simulation.net!)} ETH</dd></>}<dt>Estimated gas</dt><dd>{simulation.estimatedGas.toString()}</dd>{simulation.invocation&&<><dt>Committed invocation bytes</dt><dd>{simulation.invocation}</dd></>}</dl><p>Observed against the current state. Future execution and gas requirements can change. No transaction was sent.</p></div>}
      </section>
    </>}
    {error&&<p role="alert" className={styles.notice}>Read or simulation failed. {error}</p>}
  </main>;
}
