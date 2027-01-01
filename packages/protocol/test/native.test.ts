import {describe,it,expect} from "vitest";
import {decodeFunctionData,keccak256} from "viem";
import {parseNativeSpec,actionAddress,nativeDeployment,nativeBuyData,nativeCreateData,nativeMarketAbi,throttled,uintText,validateActionText} from "../src/native";
const market="0x1111111111111111111111111111111111111111" as const;
const seller="0x2222222222222222222222222222222222222222" as const;
const buyer="0x3333333333333333333333333333333333333333" as const;
const code="0x6000" as const;
describe("native Market preparation",()=>{
  it("selects seller payout only on the new deployment", () => {
    const order = { id:7n, seller, quantity:3n, orderId:11n, deadline:0n };
    const combined = { ...order, useUnits:2n, beneficiary:buyer, number:5n };
    const decode = (data: ReturnType<typeof nativeBuyData>) => decodeFunctionData({abi:nativeMarketAbi,data});
    expect(decode(nativeBuyData(order)).functionName).toBe("buy");
    expect(decode(nativeBuyData(combined)).functionName).toBe("buyAndExecute");
    expect(decode(nativeBuyData(order,true))).toEqual({functionName:"purchase",args:[7n,seller,3n,11n,0n,0n,"0x0000000000000000000000000000000000000000",0n]});
    expect(decode(nativeBuyData(combined,true))).toEqual({functionName:"purchase",args:[7n,seller,3n,11n,0n,2n,buyer,5n]});
    expect(() => nativeBuyData({...combined,useUnits:4n},true)).toThrow();
  });
  it("distinguishes RPC throttling from failed contract checks", () => {
    expect(throttled(new Error("Call failed", { cause: { status: 429 } }))).toBe(true);
    expect(throttled({cause: {cause: {code: -32005, message: "rate limit exceeded"}}})).toBe(true);
    expect(throttled({code: -32005, message: "block range exceeded"})).toBe(false);
    expect(throttled({code: 429})).toBe(true);
    expect(throttled({code: 3, message: "execution reverted: 429"})).toBe(false);
    expect(throttled(new Error("Wrong network"))).toBe(false);
  });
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
  it("binds the issuer text to creation, leaving the specification and unnamed selectors intact", () => {
    const hash=keccak256(code);
    const terms={target:market,targetHash:hash,selector:"0x12345678",words:[],minNumber:"0",maxNumber:"0",supply:"1",maxUnits:"1",
      consumable:true,deadline:"0",valuePerUnit:"0",surplusTo:seller,policy:buyer,policyHash:hash,policyConfig:"0x"};
    const spec = parseNativeSpec(JSON.stringify(terms));
    const text = { name: "Choose a color", description: "One use.\nPick <any> color." };
    expect(() => parseNativeSpec(JSON.stringify({...terms, ...text}))).toThrow(/separately/);
    for (const kind of ["create", "createAndAsk"] as const) {
      const op = {kind, spec, owner:seller, price:7n, minNet:6n};
      const unnamed = decodeFunctionData({abi:nativeMarketAbi, data:nativeCreateData(op)});
      expect(unnamed.functionName).toBe(kind);
      const named = decodeFunctionData({abi:nativeMarketAbi, data:nativeCreateData({...op, text})});
      expect(named.functionName).toBe(kind === "create" ? "createNamed" : "createNamedAndAsk");
      expect(named.args).toEqual([...(unnamed.args ?? []), text.name, text.description]);
    }
  });
  it("checks UTF-8 byte limits and rejects malformed or misleading control characters", () => {
    const check = (name:string, description="") => validateActionText({name, description});
    expect(() => check("🖌".repeat(24), "é".repeat(256))).not.toThrow();
    expect(() => check("🖌".repeat(24)+"x")).toThrow();
    expect(() => check("Paint", "é".repeat(256)+"x")).toThrow();
    for (const name of ["", " ", "\u200D\u2060", "\u00AD", "\uFE0F", "\u2800", "\uFEFFPaint", "a\nb"])
      expect(() => check(name, "a\nb")).toThrow();
    expect(() => check("Paint", "\uFEFFOne use")).toThrow();
    expect(() => check("🖌\uFE0F", "One\uFEFF use")).not.toThrow();
    for (const invalid of ["\x00", "\r", "\u0085", "\u061c", "\u2028", "\u2029", "\u202e", "\u2066", "\ud800"]) {
      expect(() => check("Paint"+invalid)).toThrow();
      expect(() => check("Paint", invalid)).toThrow();
    }
  });
  it("encodes combined acquisition and bounded use",()=>{
    const input={id:7n,seller,quantity:3n,orderId:11n,deadline:0n,useUnits:2n,beneficiary:buyer,number:5n};
    expect(decodeFunctionData({abi:nativeMarketAbi,data:nativeBuyData(input)}).args).toEqual([7n,seller,3n,11n,0n,2n,buyer,5n]);
    expect(()=>nativeBuyData({...input,useUnits:4n})).toThrow();
  });
});
