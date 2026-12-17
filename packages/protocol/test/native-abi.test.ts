import {readFileSync} from "node:fs";
import {join} from "node:path";
import {describe,it,expect} from "vitest";
import {nativeMarketAbi,nativeActionAbi,nativePaymentsAbi,nativeListingsAbi,nativeNftPolicyAbi} from "../src/native";
type Param={type:string;name?:string;components?:readonly Param[]};
type Fn={type:string;name?:string;stateMutability?:string;inputs?:readonly Param[];outputs?:readonly Param[]};
const shape=(params:readonly Param[]=[]):unknown=>params.map(p=>({type:p.type,components:p.components?.map(c=>({name:c.name,type:c.type,components:shape(c.components)}))}));
const dir=process.env.MARKET_NATIVE_ARTIFACTS;
describe("native ABI against canonical compiler output",()=>{
  it.skipIf(!dir)("matches every selected function including tuple components",()=>{
    for(const [name,expected] of [["Market",nativeMarketAbi],["Action",nativeActionAbi],["Payments",nativePaymentsAbi],["NFTListings",nativeListingsAbi],["NFTPolicy",nativeNftPolicyAbi]] as const){
      const actual:Fn[]=JSON.parse(readFileSync(join(dir!,name+".sol",name+".json"),"utf8")).abi;
      if(name==="Market"||name==="Action"){
        for(const removed of ["surrender","Surrendered","maySurrender"]){
          expect(actual.some(item=>item.name===removed)).toBe(false);
        }
      }
      for(const f of expected){
        if(f.type!=="function")continue;
        const match=actual.find(a=>a.type==="function"&&a.name===f.name);
        expect(match,f.name).toBeDefined();
        expect(match!.stateMutability).toBe(f.stateMutability);
        expect(shape(match!.inputs)).toEqual(shape(f.inputs));
        expect(shape(match!.outputs)).toEqual(shape(f.outputs));
      }
    }
  });
});
