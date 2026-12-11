import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
import {createPublicClient,createWalletClient,http,getAddress,parseAbi,keccak256,decodeFunctionResult,encodeFunctionData,toFunctionSelector,zeroAddress,zeroHash,parseEther,type Address,type Hex} from "viem";
import {foundry} from "viem/chains";
import * as native from "../src/native";

const manifestPath=process.env.MARKET_NATIVE_LOCAL_MANIFEST;
const rpc="http://127.0.0.1:18545";
describe("native client against a disposable canonical deployment",()=>{
  it.skipIf(!manifestPath)("simulates every native lifecycle operation, preserving actual state until an explicit fixture transition",async()=>{
    const manifest=JSON.parse(readFileSync(manifestPath!,"utf8"));
    const pub=createPublicClient({chain:foundry,transport:http(rpc)});
    expect(manifest.chainId).toBe(31337);
    expect(await pub.getChainId()).toBe(31337);
    const market=getAddress(manifest.contracts.Market.address);
    const holder=getAddress(manifest.rateOwner),buyer=getAddress(manifest.incomeOwner);
    const fee=getAddress(manifest.contracts.FeePolicy.address);
    const d=native.nativeDeployment("31337",market,manifest.contracts.Market.runtimeKeccak,{
      nftPolicy:native.optionalNativeIdentity(manifest.contracts.NFTPolicy.address,manifest.contracts.NFTPolicy.runtimeKeccak),
      nftListings:native.optionalNativeIdentity(manifest.contracts.NFTListings.address,manifest.contracts.NFTListings.runtimeKeccak),
    });
    expect(keccak256((await pub.getCode({address:market}))!)).toBe(d.runtimeHash);
    const simulate=async(plan:native.NativePlan)=>{
      const block=await pub.getBlockNumber({cacheTime:0});
      const result=await native.simulateNative(pub,d,plan.call);
      expect(result.estimatedGas).toBeGreaterThan(0n);
      expect(await pub.getBlockNumber({cacheTime:0})).toBe(block);
      return result.result;
    };
    // Fixture transactions occur only on the explicitly checked local test chain.
    const fixture=async(account:Address,to:Address,data:Hex,value=0n)=>{
      expect(await pub.getChainId()).toBe(31337);
      const wallet=createWalletClient({account,chain:foundry,transport:http(rpc)});
      const hash=await wallet.sendTransaction({to,data,value,gas:3_000_000n});
      expect((await pub.waitForTransactionReceipt({hash})).status).toBe("success");
    };
    const operation=(account:Address,op:native.NativeOperation)=>native.planNativeOperation(pub,d,account,op);
    const simOp=async(account:Address,op:native.NativeOperation)=>{const plan=await operation(account,op);await simulate(plan);return plan;};
    const applyFixture=async(plan:native.NativePlan)=>fixture(plan.call.account,plan.call.to,plan.call.data,plan.call.value);
    const rateId=BigInt(manifest.rateId);
    const rateAbi=parseAbi(["function rate() view returns(uint16)"]);
    const rate=await native.inspectNativeAction(pub,d,rateId,holder);
    expect(rate.live).toBe(true);expect(rate.balance).toBe(1n);expect(rate.spec.consumable).toBe(false);expect(rate.backing).toBe("unknown");
    const page=await native.nativeOrders(pub,d,rateId,"ask");
    expect(page.rows.some(r=>r.maker.toLowerCase()===holder.toLowerCase())).toBe(true);
    const named=await native.nativeOrder(pub,d,rateId,"ask",holder);
    expect(named.order.orderId).toBe(rate.ask[1].orderId);
    expect(named.order.quantity).toBe(1n);
    const purchase={id:rateId,account:buyer,seller:holder,quantity:1n,orderId:named.order.orderId,expectedGross:named.order.price,deadline:0n};
    await simulate(await native.planNativeBuy(pub,d,purchase));
    const combined=await native.planNativeBuy(pub,d,{...purchase,useUnits:1n,beneficiary:buyer,number:25n});
    expect(combined.call.value).toBe(named.order.price);expect(combined.deductions).toEqual([]);
    await simulate(combined);
    await simulate(await native.planNativeExecution(pub,d,{id:rateId,account:holder,quantity:1n,beneficiary:holder,number:25n}));
    expect(await pub.readContract({address:fee,abi:rateAbi,functionName:"rate"})).toBe(100);
    expect((await native.inspectNativeAction(pub,d,rateId,holder)).balance).toBe(1n);
    await simOp(holder,{kind:"ask",id:rateId,quantity:1n,price:parseEther("2"),minNet:0n});
    await simOp(holder,{kind:"cancelAsk",id:rateId});
    const bid=await simOp(buyer,{kind:"bid",id:rateId,quantity:1n,price:parseEther("1")});
    expect(bid.call.value).toBe(parseEther("1"));await applyFixture(bid);
    const namedBid=await native.nativeOrder(pub,d,rateId,"bid",buyer);
    expect((await native.nativeOrders(pub,d,rateId,"bid")).rows).toHaveLength(1);
    const sale=await native.planNativeSell(pub,d,{id:rateId,account:holder,bidder:buyer,quantity:1n,orderId:namedBid.order.orderId,expectedGross:namedBid.order.price,minNet:namedBid.order.price,deadline:0n});
    expect(sale.call.value).toBe(0n);await simulate(sale);
    const canceled=await simOp(buyer,{kind:"cancelBid",id:rateId});
    expect(canceled.refund).toBe(parseEther("1"));expect(canceled.refundTo?.toLowerCase()).toBe(buyer.toLowerCase());
    await simOp(holder,{kind:"transfer",from:holder,recipient:buyer,id:rateId,quantity:1n});
    await simOp(holder,{kind:"batchTransfer",from:holder,recipient:buyer,ids:[rateId],quantities:[1n]});
    await simOp(holder,{kind:"approval",operator:buyer,approved:true});
    expect((await native.nativeOrder(pub,d,rateId,"bid",buyer)).order.quantity).toBe(1n);
    await expect(native.planNativeBuy(pub,d,{...purchase,orderId:purchase.orderId+1n})).rejects.toThrow(/Quote changed/);

    const payments=getAddress(manifest.contracts.Payments.address);
    const initialCredit=(await native.inspectNativeCredits(pub,d,buyer)).credit;
    const deposit=await simOp(holder,{kind:"deposit",recipient:buyer,amount:123n});
    expect(deposit.call.value).toBe(123n);expect((await native.inspectNativeCredits(pub,d,buyer)).credit).toBe(initialCredit);
    await applyFixture(deposit);
    const withdraw=await simOp(buyer,{kind:"withdraw",recipient:holder,amount:123n});
    expect(withdraw.credit).toBe(initialCredit+123n);expect(withdraw.call.value).toBe(0n);
    expect((await native.inspectNativeCredits(pub,d,buyer)).credit).toBe(initialCredit+123n);

    // A prepaid consumable fixture uses the real Payments deposit operation.
    // All economic assertions are observations of the actual compiled core.
    const spec:native.NativeSpec={target:payments,targetHash:manifest.contracts.Payments.runtimeKeccak,selector:toFunctionSelector("depositFor(address)"),
      words:[{source:3,value:zeroHash}],minNumber:0n,maxNumber:0n,supply:2n,maxUnits:1n,consumable:true,cancelable:true,deadline:0n,
      backingPerUnit:1000n,backingSpentPerUnit:600n,valuePerUnit:600n,refundTo:holder,surplusTo:holder,policy:zeroAddress,policyHash:zeroHash,policyConfig:"0x"};
    const serialized=JSON.stringify(spec,(_,v)=>typeof v==="bigint"?v.toString():v);
    expect(native.parseNativeSpec(serialized)).toEqual(spec);
    await simOp(holder,{kind:"create",spec,owner:holder,price:0n,minNet:0n});
    const create=await operation(holder,{kind:"createAndAsk",spec,owner:holder,price:100n,minNet:100n});
    expect(create.call.value).toBe(2000n);
    const actionId=decodeFunctionResult({abi:native.nativeMarketAbi,functionName:"createAndAsk",data:await simulate(create)});
    await applyFixture(create);
    const action=await native.inspectNativeAction(pub,d,actionId,holder);
    expect(action.balance).toBe(2n);
    const surrender=await simOp(holder,{kind:"surrender",id:actionId,quantity:1n});expect(surrender.refund).toBe(1000n);
    const sweep=await simOp(holder,{kind:"sweepSurplus",id:actionId});expect(sweep.refund).toBe(0n);
    const execute=await native.planNativeExecution(pub,d,{id:actionId,account:holder,quantity:1n,beneficiary:buyer,number:0n});
    expect(execute.refund).toBe(400n);expect(execute.targetValue).toBe(600n);expect(execute.call.value).toBe(0n);
    const receiptId=decodeFunctionResult({abi:native.nativeMarketAbi,functionName:"execute",data:await simulate(execute)});
    expect(receiptId).toBeGreaterThanOrEqual(1n<<160n);
    expect((await native.inspectNativeAction(pub,d,actionId,holder)).balance).toBe(2n);
    await applyFixture(execute);
    const receipt=await native.inspectNativeReceipt(pub,d,receiptId,holder);
    expect(receipt.source).toBe(actionId);expect(receipt.supply).toBe(0n);
    const claim=await simOp(holder,{kind:"claimReceipt",id:receiptId,recipient:holder});
    expect((await native.inspectNativeReceipt(pub,d,receiptId,holder)).supply).toBe(0n);
    await applyFixture(claim);
    await simOp(holder,{kind:"transfer",from:holder,recipient:buyer,id:receiptId,quantity:1n});
    expect((await native.inspectNativeReceipt(pub,d,receiptId,holder)).balance).toBe(1n);
  },120000);

  it.skipIf(!manifestPath||!process.env.MARKET_NATIVE_LOCAL_NFT_ARTIFACT)("checks real NFT discovery and separately labelled native fee and royalty",async()=>{
    const manifest=JSON.parse(readFileSync(manifestPath!,"utf8"));
    const pub=createPublicClient({chain:foundry,transport:http(rpc)});
    expect(manifest.chainId).toBe(31337);expect(await pub.getChainId()).toBe(31337);
    const seller=getAddress(manifest.incomeOwner),buyer=getAddress(manifest.rateOwner);
    const market=getAddress(manifest.contracts.Market.address),listing=getAddress(manifest.contracts.NFTListings.address);
    const d=native.nativeDeployment("31337",market,manifest.contracts.Market.runtimeKeccak,{
      nftPolicy:native.optionalNativeIdentity(manifest.contracts.NFTPolicy.address,manifest.contracts.NFTPolicy.runtimeKeccak),
      nftListings:native.optionalNativeIdentity(listing,manifest.contracts.NFTListings.runtimeKeccak)
    });
    const artifact=JSON.parse(readFileSync(process.env.MARKET_NATIVE_LOCAL_NFT_ARTIFACT!,"utf8"));
    const wallet=createWalletClient({account:seller,chain:foundry,transport:http(rpc)});
    const royalty=getAddress("0x000000000000000000000000000000000000beef");
    const nftReceipt=await pub.waitForTransactionReceipt({hash:await wallet.deployContract({abi:artifact.abi,bytecode:artifact.bytecode.object,args:[royalty],gas:3_000_000n})});
    expect(nftReceipt.status).toBe("success");const nft=nftReceipt.contractAddress!;
    const abi=parseAbi(["function mint(address to,uint256 id)","function approve(address to,uint256 id)","function ownerOf(uint256 id) view returns(address)"]);
    const send=async(data:Hex)=>{
      expect(await pub.getChainId()).toBe(31337);
      expect((await pub.waitForTransactionReceipt({hash:await wallet.sendTransaction({to:nft,data,gas:300_000n})})).status).toBe("success");
    };
    await send(encodeFunctionData({abi,functionName:"mint",args:[seller,1n]}));
    await send(encodeFunctionData({abi,functionName:"approve",args:[listing,1n]}));
    const price=parseEther("1");
    const list=await native.planNativeOperation(pub,d,seller,{kind:"listNFT",collection:nft,tokenId:1n,feeBps:100,price,minNet:parseEther("0.94")});
    const predicted=decodeFunctionResult({abi:native.nativeListingsAbi,functionName:"list",data:(await native.simulateNative(pub,d,list.call)).result});
    expect(await pub.readContract({address:nft,abi,functionName:"ownerOf",args:[1n]})).toBe(seller);
    expect((await pub.waitForTransactionReceipt({hash:await wallet.sendTransaction({to:list.call.to,data:list.call.data,value:list.call.value,gas:3_000_000n})})).status).toBe("success");
    expect((await native.discoverNativeNFT(pub,d,nft,1n)).id).toBe(predicted);
    const ask=await native.nativeOrder(pub,d,predicted,"ask",seller);
    const plan=await native.planNativeBuy(pub,d,{id:predicted,account:buyer,seller,quantity:1n,orderId:ask.order.orderId,expectedGross:price,deadline:0n,useUnits:1n,beneficiary:buyer,number:0n});
    expect(plan.net).toBe(parseEther("0.94"));
    expect(plan.deductions.map(p=>[p.label,p.amount])).toEqual([["Native NFT fee",parseEther("0.01")],["Native NFT royalty",parseEther("0.05")]]);
    expect(plan.deductions[1]!.recipient.toLowerCase()).toBe(royalty.toLowerCase());
    expect((await native.simulateNative(pub,d,plan.call)).estimatedGas).toBeGreaterThan(0n);
    expect((await native.inspectNativeAction(pub,d,predicted,seller)).balance).toBe(1n);
    expect((await native.discoverNativeNFT(pub,d,nft,1n)).id).toBe(predicted);
  },120000);
});
