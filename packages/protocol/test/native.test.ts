import {describe,it,expect} from "vitest";
import {decodeFunctionData,keccak256} from "viem";
import {parseNativeSpec,actionAddress,nativeDeployment,nativeBuyData,nativeMarketAbi,uintText} from "../src/native";
const market="0x1111111111111111111111111111111111111111" as const;
const seller="0x2222222222222222222222222222222222222222" as const;
const buyer="0x3333333333333333333333333333333333333333" as const;
const code="0x6000" as const;
describe("native Market preparation",()=>{
  it("rejects receipt IDs and invalid configuration",()=>{
    expect(()=>actionAddress(1n<<160n)).toThrow();
    expect(()=>actionAddress(0n)).toThrow();
    expect(()=>nativeDeployment("1",market,undefined)).toThrow();
    expect(()=>uintText("-1")).toThrow();
    expect(()=>uintText("1.5")).toThrow();
  });
  it("accepts current terms and rejects obsolete lifecycle and reserve fields",()=>{
    const hash=keccak256(code);
    const terms={target:market,targetHash:hash,selector:"0x12345678",words:[],minNumber:"0",maxNumber:"0",supply:"1",maxUnits:"1",
      consumable:true,deadline:"0",valuePerUnit:"1000",surplusTo:seller,policy:buyer,policyHash:hash,policyConfig:"0x"};
    const parse=(change:object)=>parseNativeSpec(JSON.stringify({...terms,...change}));
    expect(parse({}).valuePerUnit).toBe(1000n);
    expect(parse({deadline:"123"}).deadline).toBe(123n);
    expect(parse({consumable:false}).valuePerUnit).toBe(1000n);
    expect(()=>parse({cancelable:false})).toThrow(/Legacy/);
    expect(()=>parse({cancelable:true})).toThrow(/Legacy/);
    expect(()=>parse({refundTo:seller})).toThrow(/Legacy/);
    expect(()=>parse({backingSpentPerUnit:"600"})).toThrow(/Legacy/);
    expect(()=>parse({backingPerUnit:"0"})).toThrow(/Legacy/);
    expect(()=>parse({backingPerUnit:"600"})).toThrow(/Legacy/);
  });
  it("encodes native buy without obsolete maxGross",()=>{
    const input={id:7n,seller,quantity:3n,orderId:11n,deadline:0n};
    const decoded=decodeFunctionData({abi:nativeMarketAbi,data:nativeBuyData(input)});
    expect(decoded.functionName).toBe("buy");
    expect(decoded.args).toEqual([7n,seller,3n,11n,0n]);
  });
  it("encodes combined acquisition and bounded use",()=>{
    const input={id:7n,seller,quantity:3n,orderId:11n,deadline:0n,useUnits:2n,beneficiary:buyer,number:5n};
    expect(decodeFunctionData({abi:nativeMarketAbi,data:nativeBuyData(input)}).args).toEqual([7n,seller,3n,11n,0n,2n,buyer,5n]);
    expect(()=>nativeBuyData({...input,useUnits:4n})).toThrow();
  });
});
