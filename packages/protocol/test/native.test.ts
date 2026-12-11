import {describe,it,expect,vi} from "vitest";
import {decodeFunctionData,keccak256,type PublicClient} from "viem";
import {actionAddress,nativeDeployment,nativeBuyData,nativeMarketAbi,uintText,nativeBlock,simulateNative} from "../src/native";
const market="0x1111111111111111111111111111111111111111" as const;
const seller="0x2222222222222222222222222222222222222222" as const;
const buyer="0x3333333333333333333333333333333333333333" as const;
const code="0x6000" as const;
const d=nativeDeployment("31337",market,keccak256(code));
describe("native Market preparation",()=>{
  it("rejects receipt IDs and invalid configuration",()=>{
    expect(()=>actionAddress(1n<<160n)).toThrow();
    expect(()=>actionAddress(0n)).toThrow();
    expect(()=>nativeDeployment("1",market,undefined)).toThrow();
    expect(()=>uintText("-1")).toThrow();
    expect(()=>uintText("1.5")).toThrow();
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
  it("checks chain and exact Market code before reads",async()=>{
    const pub={getChainId:vi.fn().mockResolvedValue(31337),getBlockNumber:vi.fn().mockResolvedValue(10n),getCode:vi.fn().mockResolvedValue(code)};
    expect(await nativeBlock(pub as unknown as PublicClient,d)).toBe(10n);
    expect(pub.getBlockNumber).toHaveBeenCalledWith({cacheTime:0});
    pub.getCode.mockResolvedValue("0x6001");
    await expect(nativeBlock(pub as unknown as PublicClient,d)).rejects.toThrow(/identity/);
  });
  it("simulates the exact account, calldata, destination and value without sending",async()=>{
    const pub={getChainId:vi.fn().mockResolvedValue(31337),getBlockNumber:vi.fn().mockResolvedValue(10n),getCode:vi.fn().mockResolvedValue(code),call:vi.fn().mockResolvedValue({data:"0x"}),estimateGas:vi.fn().mockResolvedValue(500000n)};
    const data=nativeBuyData({id:7n,seller,quantity:1n,orderId:11n,deadline:0n});
    const call={chainId:31337,to:market,account:buyer,data,value:123n,blockNumber:9n};
    expect((await simulateNative(pub as unknown as PublicClient,d,call)).estimatedGas).toBe(500000n);
    expect(pub.call).toHaveBeenCalledWith({account:buyer,to:market,data,value:123n,blockNumber:10n});
    expect(pub.estimateGas).toHaveBeenCalledWith({account:buyer,to:market,data,value:123n});
  });
});
