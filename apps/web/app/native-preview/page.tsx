"use client";

import {useEffect,useState} from "react";
import {ConnectButton} from "@rainbow-me/rainbowkit";
import {useAccount,useChainId,usePublicClient} from "wagmi";
import {formatEther,getAddress,type Address,type PublicClient} from "viem";
import {native} from "@market/protocol";
import styles from "./preview.module.css";

const modes=[
  ["execute","Exercise owned units"],["buy","Buy selected ask"],["buyAndExecute","Buy and exercise"],["sell","Sell to selected bid"],
  ["ask","Create or replace ask"],["bid","Place funded bid"],["cancelAsk","Cancel ask"],["cancelBid","Cancel bid"],
  ["surrender","Surrender units"],["sweepSurplus","Sweep fixed surplus"],["claimReceipt","Claim receipt"],
  ["transfer","Transfer units or receipt"],["batchTransfer","Batch transfer"],["approval","Transfer operator approval"],
  ["deposit","Deposit settled credit"],["withdraw","Withdraw settled credit"],
  ["create","Create action"],["createAndAsk","Create and list action"],["listNFT","Atomic NFT listing"]
] as const;
type Mode=typeof modes[number][0];
type Selection={id:bigint;side:"ask"|"bid";maker:Address;order:native.NativeOrder;blockNumber:bigint};
type Page=Awaited<ReturnType<typeof native.nativeOrders>>&{side:"ask"|"bid";id:bigint};
type Simulation={plan:native.NativePlan;blockNumber:bigint;estimatedGas:bigint;result:string};
const json=(v:unknown)=>JSON.stringify(v,(_,x)=>typeof x==="bigint"?x.toString():x,2);
const eth=(n:bigint)=>formatEther(n)+" ETH";
const expiry=(s:bigint)=>s===0n?"Perpetual":s>8_640_000_000_000n?s.toString()+" Unix seconds":new Date(Number(s)*1000).toISOString();
const initial={id:"",quantity:"1",useUnits:"1",number:"0",recipient:"",maker:"",deadline:"0",price:"0",minNet:"0",amount:"0",owner:"",collection:"",tokenId:"0",feeBps:"100",ids:"",quantities:"",spec:"",operator:""};
type Draft=typeof initial;
export default function NativePreview(){
  const pub=usePublicClient() as PublicClient|undefined;
  const {address:account}=useAccount();
  const chain=useChainId();
  const [draft,setDraft]=useState(initial);
  const [mode,setMode]=useState<Mode>("execute");
  const [approved,setApproved]=useState(false);
  const [inspection,setInspection]=useState<native.NativeInspection|null>(null);
  const [receipt,setReceipt]=useState<Awaited<ReturnType<typeof native.inspectNativeReceipt>>|null>(null);
  const [credits,setCredits]=useState<Awaited<ReturnType<typeof native.inspectNativeCredits>>|null>(null);
  const [orders,setOrders]=useState<Page|null>(null);
  const [selected,setSelected]=useState<Selection|null>(null);
  const [simulation,setSimulation]=useState<Simulation|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const clear=()=>{setInspection(null);setReceipt(null);setOrders(null);setSelected(null);setSimulation(null);setCredits(null);};
  useEffect(()=>{clear();},[account,chain]);
  let deployment:native.NativeDeployment|undefined;
  let configError="";
  try{
    deployment=native.nativeDeployment(process.env.NEXT_PUBLIC_NATIVE_MARKET_CHAIN_ID,process.env.NEXT_PUBLIC_NATIVE_MARKET_ADDRESS,process.env.NEXT_PUBLIC_NATIVE_MARKET_RUNTIME_HASH,{
      nftPolicy:native.optionalNativeIdentity(process.env.NEXT_PUBLIC_NATIVE_NFT_POLICY_ADDRESS,process.env.NEXT_PUBLIC_NATIVE_NFT_POLICY_RUNTIME_HASH),
      nftListings:native.optionalNativeIdentity(process.env.NEXT_PUBLIC_NATIVE_NFT_LISTINGS_ADDRESS,process.env.NEXT_PUBLIC_NATIVE_NFT_LISTINGS_RUNTIME_HASH),
    });
  }catch(e){configError=e instanceof Error?e.message:"Native deployment unavailable."}
  function change(key:keyof Draft,value:string){
    setDraft(d=>({...d,[key]:value}));setSimulation(null);
    if(key==="id"){setInspection(null);setReceipt(null);setOrders(null);setSelected(null);}
    if(key==="maker")setSelected(null);
  }
  const field=(label:string,key:keyof Draft,placeholder?:string)=><label key={key}>{label}<input value={draft[key]} placeholder={placeholder} disabled={busy} onChange={e=>change(key,e.target.value)}/></label>;
  async function run(task:()=>Promise<void>){
    setBusy(true);setError("");setMessage("");setSimulation(null);
    try{await task();}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
  }
  const available=!!pub&&!!deployment;
  const id=()=>native.uintText(draft.id);
  const num=(key:keyof Draft)=>native.uintText(draft[key]);
  const address=(key:keyof Draft,fallback?:Address)=>getAddress(draft[key].trim()||fallback||"");
  const inspect=()=>run(async()=>{
    if(!pub||!deployment)return;clear();
    const token=id();
    if(token>=(1n<<160n))setReceipt(await native.inspectNativeReceipt(pub,deployment,token,account));
    else setInspection(await native.inspectNativeAction(pub,deployment,token,account));
  });
  const loadOrders=(side:"ask"|"bid",cursor=0n)=>run(async()=>{
    if(!pub||!deployment)return;
    const token=id();const page=await native.nativeOrders(pub,deployment,token,side,cursor);
    setOrders({...page,id:token,side});
  });
  const choose=(choice:Selection)=>{
    setSelected(choice);setDraft(d=>({...d,maker:choice.maker}));setSimulation(null);
  };
  const named=(side:"ask"|"bid")=>run(async()=>{
    if(!pub||!deployment)return;
    const token=id();const x=await native.nativeOrder(pub,deployment,token,side,address("maker"));
    choose({...x,id:token,side});
  });
  const readCredits=()=>run(async()=>{
    if(!pub||!deployment)return;
    setCredits(await native.inspectNativeCredits(pub,deployment,address("owner",account)));
  });
  const discover=()=>run(async()=>{
    if(!pub||!deployment)return;
    const x=await native.discoverNativeNFT(pub,deployment,address("collection"),num("tokenId"));
    clear();
    if(x.id===0n){setMessage("No matching live action was found at block "+x.blockNumber);return;}
    setDraft(d=>({...d,id:x.id.toString()}));setInspection(await native.inspectNativeAction(pub,deployment,x.id,account));
  });
  const simulate=()=>run(async()=>{
    if(!pub||!deployment||!account)return;
    const q=()=>num("quantity"), recipient=()=>address("recipient",account), minNet=()=>num("minNet"), price=()=>num("price");
    let plan:native.NativePlan;
    if(mode==="buy"||mode==="buyAndExecute"||mode==="sell"){
      const side=mode==="sell"?"bid":"ask";
      if(!selected||selected.id!==id()||selected.side!==side||selected.order.orderId===0n)
        throw new Error("Select the exact named "+side+" from the order reads first.");
      if(q()>selected.order.quantity)throw new Error("Selected order has insufficient displayed quantity.");
      const common={id:id(),account,quantity:q(),orderId:selected.order.orderId,expectedGross:q()*selected.order.price,deadline:num("deadline")};
      plan=mode==="sell"?await native.planNativeSell(pub,deployment,{...common,bidder:selected.maker,minNet:minNet()}):
        await native.planNativeBuy(pub,deployment,{...common,seller:selected.maker,...(mode==="buyAndExecute"?{useUnits:num("useUnits"),beneficiary:recipient(),number:num("number")}:{})});
    }else if(mode==="execute"){
      plan=await native.planNativeExecution(pub,deployment,{id:id(),account,quantity:q(),beneficiary:recipient(),number:num("number")});
    }else{
      let op:native.NativeOperation;
      switch(mode){
        case "create":case "createAndAsk":
          op={kind:mode,spec:native.parseNativeSpec(draft.spec),owner:address("owner",account),price:mode==="createAndAsk"?price():0n,minNet:mode==="createAndAsk"?minNet():0n};break;
        case "listNFT":op={kind:mode,collection:address("collection"),tokenId:num("tokenId"),feeBps:Number(num("feeBps")),price:price(),minNet:minNet()};break;
        case "ask":op={kind:mode,id:id(),quantity:q(),price:price(),minNet:minNet()};break;
        case "bid":op={kind:mode,id:id(),quantity:q(),price:price()};break;
        case "cancelAsk":case "cancelBid":case "sweepSurplus":op={kind:mode,id:id()};break;
        case "surrender":op={kind:mode,id:id(),quantity:q()};break;
        case "claimReceipt":op={kind:mode,id:id(),recipient:recipient()};break;
        case "transfer":op={kind:mode,id:id(),quantity:q(),recipient:recipient(),from:address("owner",account)};break;
        case "batchTransfer":op={kind:mode,ids:draft.ids.split(",").map(x=>native.uintText(x)),quantities:draft.quantities.split(",").map(x=>native.uintText(x)),recipient:recipient(),from:address("owner",account)};break;
        case "approval":op={kind:mode,operator:address("operator"),approved};break;
        case "deposit":case "withdraw":op={kind:mode,recipient:recipient(),amount:num("amount")};break;
      }
      plan=await native.planNativeOperation(pub,deployment,account,op);
    }
    const result=await native.simulateNative(pub,deployment,plan.call);
    setSimulation({plan,...result});
  });
  const trade=["buy","buyAndExecute","sell"].includes(mode);
  const quantityNeeded=["execute","buy","buyAndExecute","sell","ask","bid","surrender","transfer"].includes(mode);
  const recipientNeeded=["execute","buyAndExecute","claimReceipt","transfer","batchTransfer","deposit","withdraw"].includes(mode);
  const priceNeeded=["ask","bid","createAndAsk","listNFT"].includes(mode);
  const minimumNeeded=["sell","ask","createAndAsk","listNFT"].includes(mode);
  const ownerNeeded=["create","createAndAsk","transfer","batchTransfer"].includes(mode);
  const renderOrder=(side:"ask"|"bid",maker:Address,order:native.NativeOrder,token:bigint,blockNumber:bigint)=>
    <div className={styles.notice} key={side+maker+order.orderId.toString()}>
      <div className={styles.mono}>{maker}</div><p>{side==="ask"?"Ask":"Bid"} #{order.orderId.toString()} · {order.quantity.toString()} units · {eth(order.price)} each</p>
      {side==="ask"&&<p>Seller minimum per unit {eth(order.minNetPerUnit)}</p>}
      <button disabled={busy||order.orderId===0n} onClick={()=>choose({id:token,side,maker,order,blockNumber})}>Select order</button>
    </div>;
  return <main className={styles.page}>
    <header className={styles.header}><div><p className={styles.eyebrow}>Market 1.0.0</p><h1>Native action inspector</h1></div><ConnectButton/></header>
    <p>Inspect commitments, orders and credits, then simulate the exact operation from your connected account. Nothing on this page signs or submits transactions.</p>
    {configError?<p role="status" className={styles.notice}>{configError} Configure the approved chain, address and runtime hash.</p>:<p className={styles.mono}>Chain {deployment?.chainId} · {deployment?.market}</p>}
    <section className={styles.panel}><h2>Inspect</h2>{field("Action or receipt ID", "id","0x… or decimal")}
      <button disabled={!available||busy||!draft.id.trim()} onClick={inspect}>Inspect ID</button>
      <div className={styles.fields}>{field("NFT collection","collection")}{field("NFT token ID","tokenId")}</div>
      <button disabled={!available||busy||!deployment?.nftPolicy} onClick={discover}>Find canonical NFT action</button>
      {field("Credit owner (blank: connected account)","owner")}
      <button disabled={!available||busy||(!account&&!draft.owner)} onClick={readCredits}>Read settled credit</button>
      {credits&&<p className={styles.mono}>{credits.owner}: {eth(credits.credit)} · block {credits.blockNumber.toString()}</p>}
      {message&&<p role="status">{message}</p>}
    </section>
    {receipt&&<section className={styles.panel}><h2>Historical receipt</h2><dl className={styles.details}>
      <dt>Source action</dt><dd>{receipt.source.toString()}</dd><dt>Exercising holder</dt><dd>{receipt.holder}</dd><dt>Beneficiary</dt><dd>{receipt.beneficiary}</dd>
      <dt>Units</dt><dd>{receipt.quantity.toString()}</dd><dt>Result hash</dt><dd>{receipt.resultHash}</dd><dt>Claim state</dt><dd>{receipt.supply===1n?"Claimed":"Unclaimed"}</dd>
      <dt>Connected balance</dt><dd>{receipt.balance?.toString()??"Unknown"}</dd><dt>Observed block</dt><dd>{receipt.blockNumber.toString()}</dd></dl><p>Receipts have no execution authority or native order book.</p></section>}
    {inspection&&<>
      <section className={styles.panel}><h2>Committed operation</h2><dl className={styles.details}>
        <dt>Observed block</dt><dd>{inspection.blockNumber.toString()}</dd><dt>Action</dt><dd>{inspection.action}</dd><dt>Issuer</dt><dd>{inspection.issuer}</dd><dt>Commitment</dt><dd>{inspection.commitment}</dd>
        <dt>Lifecycle</dt><dd>{inspection.live?"Live":"Not live"} · {inspection.spec.consumable?"Consumable":"Reusable"}</dd>
        <dt>Supply</dt><dd>{inspection.supply.toString()} of {inspection.spec.supply.toString()}</dd><dt>Max units per invocation</dt><dd>{inspection.spec.maxUnits.toString()}</dd>
        <dt>Connected balance</dt><dd>{inspection.balance?.toString()??"Unknown"}</dd><dt>Target</dt><dd>{inspection.spec.target}</dd><dt>Selector</dt><dd>{inspection.spec.selector}</dd>
        <dt>Backing</dt><dd>{inspection.backing==="policy-check-passed"?"Required policy passed at observed block":inspection.backing==="unknown"?"External backing unknown":"Required check failed or unavailable"}</dd>
        <dt>Reserve per unit</dt><dd>{eth(inspection.spec.backingPerUnit)}</dd><dt>Reserve spent per use</dt><dd>{eth(inspection.spec.backingSpentPerUnit)}</dd><dt>Target value per unit</dt><dd>{eth(inspection.spec.valuePerUnit)}</dd>
        <dt>Caller value per unit</dt><dd>{eth(inspection.spec.valuePerUnit-inspection.spec.backingSpentPerUnit)}</dd>
        <dt>Refund destination</dt><dd>{BigInt(inspection.spec.refundTo)===0n?"Actual holder at burn":inspection.spec.refundTo}</dd><dt>Surplus destination</dt><dd>{inspection.spec.surplusTo}</dd>
        <dt>Expiry</dt><dd>{expiry(inspection.spec.deadline)}</dd><dt>Surrender</dt><dd>{inspection.surrenderable?"Permitted by terms":"Not currently permitted"}</dd>
      </dl><p>Canonical provenance does not certify external authority, backing or future economic value.</p>
      <details><summary>Complete immutable specification</summary><pre>{json(inspection.spec)}</pre></details></section>
      <section className={styles.panel}><h2>Native orders</h2>
        {inspection.ask[1].orderId!==0n?renderOrder("ask",...inspection.ask,inspection.id,inspection.blockNumber):<p>No gross ask.</p>}
        {inspection.bid[1].orderId!==0n?renderOrder("bid",...inspection.bid,inspection.id,inspection.blockNumber):<p>No funded bid.</p>}
        <p>Best gross records may not be fillable. Standing orders trade current permission state; external backing and accrued income can change.</p>
      </section>
    </>}
    <section className={styles.panel}><h2>Find a named order</h2>{field("Seller or bidder","maker")}
      <button disabled={!available||busy||!draft.id||!draft.maker} onClick={()=>named("ask")}>Read seller ask</button>{" "}
      <button disabled={!available||busy||!draft.id||!draft.maker} onClick={()=>named("bid")}>Read bidder bid</button>
      <p><button disabled={!available||busy||!draft.id} onClick={()=>loadOrders("ask")}>Page asks</button>{" "}<button disabled={!available||busy||!draft.id} onClick={()=>loadOrders("bid")}>Page bids</button></p>
      {orders&&<><p>{orders.side} page at block {orders.blockNumber.toString()}. Heap order is not price sorted; refresh after mutations.</p>{orders.rows.map(x=>renderOrder(orders.side,x.maker,x.order,orders.id,orders.blockNumber))}{orders.next!==0n&&<button disabled={busy} onClick={()=>loadOrders(orders.side,orders.next)}>Next page</button>}</>}
      {selected&&<p className={styles.notice}>Selected {selected.side} #{selected.order.orderId.toString()} from {selected.maker}, {eth(selected.order.price)} per unit, block {selected.blockNumber.toString()}.</p>}
    </section>
    <section className={styles.panel}><h2>Simulate native operation</h2>
      <label>Operation<select value={mode} disabled={busy} onChange={e=>{setMode(e.target.value as Mode);setSimulation(null);}}>{modes.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
      <div className={styles.fields}>
        {quantityNeeded&&field("Quantity","quantity")}
        {mode==="buyAndExecute"&&field("Units to exercise","useUnits")}
        {["execute","buyAndExecute"].includes(mode)&&field("Bounded numeric input (wei for Income)","number")}
        {recipientNeeded&&field("Recipient or beneficiary","recipient",account)}
        {ownerNeeded&&field("Initial owner or transfer source","owner",account)}
        {priceNeeded&&field("Price per unit (wei)","price")}
        {minimumNeeded&&field(mode==="sell"?"Minimum total seller net (wei)":"Minimum seller net per unit (wei)","minNet")}
        {trade&&field("Transaction deadline (Unix seconds; 0 none)","deadline")}
        {["deposit","withdraw"].includes(mode)&&field("Amount (wei)","amount")}
        {mode==="batchTransfer"&&<>{field("IDs, comma separated","ids")}{field("Quantities, comma separated","quantities")}</>}
        {mode==="approval"&&<>{field("Transfer operator","operator")}<label><input type="checkbox" checked={approved} disabled={busy} onChange={e=>{setApproved(e.target.checked);setSimulation(null);}}/>Approve operator</label></>}
        {mode==="listNFT"&&<>{field("Collection","collection")}{field("NFT token ID","tokenId")}{field("Expected fee bps","feeBps")}</>}
      </div>
      {["create","createAndAsk"].includes(mode)&&<><label>Immutable Spec JSON (integer fields as strings)<textarea rows={12} value={draft.spec} disabled={busy} onChange={e=>change("spec",e.target.value)}/></label>{inspection&&<button disabled={busy} onClick={()=>change("spec",json(inspection.spec))}>Use inspected terms as a starting point</button>}<p>Issuance alone does not grant authority. Review every term and target independently.</p></>}
      {mode==="listNFT"&&<p>Approve the configured helper for this exact token before simulating listing. The helper checks actual ownership and deposits atomically.</p>}
      <button disabled={!available||busy||!account} onClick={simulate}>{busy?"Reading or simulating…":account?"Simulate exact transaction":"Connect wallet to simulate"}</button>
      {simulation&&<section className={styles.notice}><h3>Simulation succeeded at observed state</h3><dl className={styles.details}>
        <dt>Actual caller</dt><dd>{simulation.plan.call.account}</dd><dt>Destination</dt><dd>{simulation.plan.call.to}</dd><dt>Simulation block</dt><dd>{simulation.blockNumber.toString()}</dd><dt>Preparation block</dt><dd>{simulation.plan.call.blockNumber.toString()}</dd>
        <dt>Exact ETH sent</dt><dd>{eth(simulation.plan.call.value)}</dd>
        {simulation.plan.orderId!==undefined&&<><dt>Order ID</dt><dd>{simulation.plan.orderId.toString()}</dd></>}
        {simulation.plan.gross!==undefined&&<><dt>Gross price</dt><dd>{eth(simulation.plan.gross)}</dd></>}
        {simulation.plan.net!==undefined&&<><dt>Quoted seller credit</dt><dd>{eth(simulation.plan.net)}</dd></>}
        {simulation.plan.deductions?.map((p,i)=><div key={i} style={{display:"contents"}}><dt>{p.label}</dt><dd>{eth(p.amount)} to {p.recipient}</dd></div>)}
        {simulation.plan.exerciseValue!==undefined&&<><dt>Caller exercise funding</dt><dd>{eth(simulation.plan.exerciseValue)}</dd></>}
        {simulation.plan.targetValue!==undefined&&<><dt>Committed target value</dt><dd>{eth(simulation.plan.targetValue)}</dd></>}
        {simulation.plan.refund!==undefined&&<><dt>Expected credit release</dt><dd>{eth(simulation.plan.refund)}{simulation.plan.refundTo?" to "+simulation.plan.refundTo:""}</dd></>}
        {simulation.plan.credit!==undefined&&<><dt>Observed caller credit</dt><dd>{eth(simulation.plan.credit)}</dd></>}
        <dt>Estimated gas</dt><dd>{simulation.estimatedGas.toString()}</dd>
        {simulation.plan.invocation&&<><dt>Committed invocation</dt><dd>{simulation.plan.invocation}</dd></>}
        <dt>Calldata</dt><dd>{simulation.plan.call.data}</dd><dt>Return bytes</dt><dd>{simulation.result}</dd>
      </dl>{simulation.plan.description&&<p>{simulation.plan.description}</p>}<p>Economic reads are observations at the preparation block. State and required gas may change. Successful return bytes do not certify arbitrary external effects. No transaction was submitted.</p></section>}
    </section>
    {error&&<p role="alert" className={styles.notice}>Read or simulation failed. {error}</p>}
  </main>;
}
