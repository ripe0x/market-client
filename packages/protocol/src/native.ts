import { encodeFunctionData, getAddress, isAddress, keccak256, parseAbi, type Address, type Hex, type PublicClient } from "viem";

/** Native Market 1.0.0 subset. Legacy NFT order helpers are deliberately separate. */
export const nativeMarketAbi = parseAbi([
  "struct Order { uint256 quantity; uint256 price; uint256 minNetPerUnit; uint256 orderId; }",
  "function isAction(uint256 id) view returns (bool)",
  "function actionOf(uint256 id) view returns (address)",
  "function live(uint256 id) view returns (bool)",
  "function totalSupply(uint256 id) view returns (uint256)",
  "function balanceOf(address owner,uint256 id) view returns (uint256)",
  "function bestAsk(uint256 id) view returns (address,Order)",
  "function bestBid(uint256 id) view returns (address,Order)",
  "function askOf(uint256 id,address seller) view returns (Order)",
  "function bidOf(uint256 id,address bidder) view returns (Order)",
  "function quoteBuy(uint256 id,address seller,address buyer,uint256 quantity) view returns (uint256 gross,uint256 net,uint256 orderId)",
  "function quoteSell(uint256 id,address seller,address bidder,uint256 quantity) view returns (uint256 gross,uint256 net,uint256 orderId)",
  "function buy(uint256 id,address seller,uint256 quantity,uint256 orderId,uint64 validUntil) payable",
  "function buyAndExecute(uint256 id,address seller,uint256 quantity,uint256 orderId,uint64 validUntil,uint256 useUnits,address beneficiary,uint256 number) payable returns (uint256 receiptId)",
  "function sell(uint256 id,address bidder,uint256 quantity,uint256 orderId,uint256 minNet,uint64 validUntil)",
  "function execute(uint256 id,uint256 quantity,address beneficiary,uint256 number) payable returns (uint256 receiptId)",
  "function surrender(uint256 id,uint256 quantity)",
]);
export const nativeActionAbi = parseAbi([
  "struct Word { uint8 source; bytes32 value; }",
  "struct Spec { address target; bytes32 targetHash; bytes4 selector; Word[] words; uint256 minNumber; uint256 maxNumber; uint256 supply; uint256 maxUnits; bool consumable; bool cancelable; uint64 deadline; uint256 backingPerUnit; uint256 backingSpentPerUnit; uint256 valuePerUnit; address refundTo; address surplusTo; address policy; bytes32 policyHash; bytes policyConfig; }",
  "struct Context { address holder; address beneficiary; uint256 units; uint256 number; }",
  "function issuer() view returns (address)",
  "function spec() view returns (Spec)",
  "function commitment() view returns (bytes32)",
  "function funding(uint256 q) view returns (uint256 callerValue,uint256 targetValue)",
  "function preview(Context c) view returns (bytes)",
  "function requireBacked() view",
  "function maySurrender() view returns (bool)",
]);

export type NativeDeployment = { chainId: number; market: Address; runtimeHash: Hex };
export type NativeCall = { chainId: number; to: Address; account: Address; data: Hex; value: bigint; blockNumber: bigint };
const MAX_UINT256 = (1n << 256n) - 1n;
const MAX_UINT160 = (1n << 160n) - 1n;
const MAX_UINT64 = (1n << 64n) - 1n;
const ZERO = "0x0000000000000000000000000000000000000000";
export function uintText(input: string, max = MAX_UINT256): bigint {
  if (!/^(?:[0-9]+|0x[0-9a-fA-F]+)$/.test(input.trim())) throw new Error("Enter a nonnegative integer.");
  const n = BigInt(input.trim());
  if (n > max) throw new Error("Integer exceeds the permitted range.");
  return n;
}
export function actionAddress(id: bigint): Address {
  if (id <= 0n || id > MAX_UINT160) throw new Error("Enter a native action ID, not a receipt ID.");
  return getAddress("0x" + id.toString(16).padStart(40, "0"));
}
export function nativeDeployment(chainId: string | undefined, market: string | undefined, runtimeHash: string | undefined): NativeDeployment {
  if (!chainId || !/^[0-9]+$/.test(chainId) || ![1,11155111,31337].includes(Number(chainId))) throw new Error("Native Market chain is not configured.");
  if (!market || !isAddress(market) || market.toLowerCase() === ZERO) throw new Error("Native Market address is not configured.");
  if (!runtimeHash || !/^0x[0-9a-fA-F]{64}$/.test(runtimeHash) || BigInt(runtimeHash)===0n) throw new Error("Native Market runtime hash is not configured.");
  return { chainId: Number(chainId), market: getAddress(market), runtimeHash: runtimeHash.toLowerCase() as Hex };
}
export async function nativeBlock(pub: PublicClient, d: NativeDeployment) {
  if (await pub.getChainId() !== d.chainId) throw new Error("Wrong network for this native deployment.");
  const blockNumber = await pub.getBlockNumber();
  const code = await pub.getCode({ address: d.market, blockNumber });
  if (!code || code === "0x" || keccak256(code).toLowerCase() !== d.runtimeHash.toLowerCase())
    throw new Error("Native Market runtime identity does not match the configured deployment.");
  return blockNumber;
}
async function knownAction(pub: PublicClient, d: NativeDeployment, id: bigint, blockNumber: bigint) {
  const expected = actionAddress(id);
  const canonical = await pub.readContract({ address:d.market,abi:nativeMarketAbi,functionName:"isAction",args:[id],blockNumber });
  if (!canonical) throw new Error("This ID is not a canonical action.");
  const actual = await pub.readContract({ address:d.market,abi:nativeMarketAbi,functionName:"actionOf",args:[id],blockNumber });
  if (actual.toLowerCase() !== expected.toLowerCase()) throw new Error("Action address and canonical ID disagree.");
  return actual;
}
export async function inspectNativeAction(pub: PublicClient,d:NativeDeployment,id:bigint,account?:Address) {
  const blockNumber=await nativeBlock(pub,d);
  const action=await knownAction(pub,d,id,blockNumber);
  const [spec,issuer,commitment,supply,live,ask,bid,surrenderable,balance]=await Promise.all([
    pub.readContract({address:action,abi:nativeActionAbi,functionName:"spec",blockNumber}),
    pub.readContract({address:action,abi:nativeActionAbi,functionName:"issuer",blockNumber}),
    pub.readContract({address:action,abi:nativeActionAbi,functionName:"commitment",blockNumber}),
    pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"totalSupply",args:[id],blockNumber}),
    pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"live",args:[id],blockNumber}),
    pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"bestAsk",args:[id],blockNumber}),
    pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"bestBid",args:[id],blockNumber}),
    pub.readContract({address:action,abi:nativeActionAbi,functionName:"maySurrender",blockNumber}),
    account ? pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"balanceOf",args:[account,id],blockNumber}) : Promise.resolve(null),
  ]);
  // A successful no-policy check verifies code identity only, not external authority.
  let backing:"unknown"|"policy-check-passed"|"check-failed-or-unavailable"="unknown";
  try {
    await pub.readContract({address:action,abi:nativeActionAbi,functionName:"requireBacked",blockNumber});
    if (spec.policy.toLowerCase()!==ZERO) backing="policy-check-passed";
  } catch { backing="check-failed-or-unavailable"; }
  return {chainId:d.chainId,market:d.market,blockNumber,id,action,spec,issuer,commitment,supply,live,ask,bid,surrenderable,balance,backing};
}
export type NativeInspection=Awaited<ReturnType<typeof inspectNativeAction>>;
function positive(n:bigint){if(n<=0n||n>MAX_UINT256)throw new Error("Quantity must be positive.");}
function deadlineCheck(n:bigint){if(n<0n||n>MAX_UINT64)throw new Error("Invalid transaction deadline.");}
export function nativeBuyData(input:{id:bigint;seller:Address;quantity:bigint;orderId:bigint;deadline:bigint;useUnits?:bigint;beneficiary?:Address;number?:bigint}) {
  actionAddress(input.id);positive(input.quantity);positive(input.orderId);deadlineCheck(input.deadline);
  if(input.useUnits===undefined)return encodeFunctionData({abi:nativeMarketAbi,functionName:"buy",args:[input.id,input.seller,input.quantity,input.orderId,input.deadline]});
  positive(input.useUnits);
  if(input.useUnits>input.quantity||!input.beneficiary||input.number===undefined)throw new Error("Invalid combined execution.");
  return encodeFunctionData({abi:nativeMarketAbi,functionName:"buyAndExecute",args:[input.id,input.seller,input.quantity,input.orderId,input.deadline,input.useUnits,input.beneficiary,input.number]});
}
export async function planNativeBuy(pub:PublicClient,d:NativeDeployment,input:{id:bigint;account:Address;seller:Address;quantity:bigint;orderId:bigint;expectedGross:bigint;deadline:bigint;useUnits?:bigint;beneficiary?:Address;number?:bigint}) {
  const data=nativeBuyData(input);
  const blockNumber=await nativeBlock(pub,d);
  const action=await knownAction(pub,d,input.id,blockNumber);
  const [gross,net,orderId]=await pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"quoteBuy",args:[input.id,input.seller,input.account,input.quantity],blockNumber});
  if(orderId!==input.orderId||gross!==input.expectedGross)throw new Error("Quote changed. Inspect the order again.");
  let exerciseValue=0n;let invocation:Hex|undefined;
  if(input.useUnits!==undefined){
    [exerciseValue]=await pub.readContract({address:action,abi:nativeActionAbi,functionName:"funding",args:[input.useUnits],blockNumber});
    invocation=await pub.readContract({address:action,abi:nativeActionAbi,functionName:"preview",args:[{holder:input.account,beneficiary:input.beneficiary!,units:input.useUnits,number:input.number!}],blockNumber});
  }
  const call:NativeCall={chainId:d.chainId,to:d.market,account:input.account,data,value:gross+exerciseValue,blockNumber};
  return {call,gross,net,orderId,exerciseValue,invocation};
}
export async function planNativeExecution(pub:PublicClient,d:NativeDeployment,input:{id:bigint;account:Address;quantity:bigint;beneficiary:Address;number:bigint}) {
  positive(input.quantity);
  const blockNumber=await nativeBlock(pub,d);
  const action=await knownAction(pub,d,input.id,blockNumber);
  const [value,targetValue]=await pub.readContract({address:action,abi:nativeActionAbi,functionName:"funding",args:[input.quantity],blockNumber});
  const invocation=await pub.readContract({address:action,abi:nativeActionAbi,functionName:"preview",args:[{holder:input.account,beneficiary:input.beneficiary,units:input.quantity,number:input.number}],blockNumber});
  const data=encodeFunctionData({abi:nativeMarketAbi,functionName:"execute",args:[input.id,input.quantity,input.beneficiary,input.number]});
  return {call:{chainId:d.chainId,to:d.market,account:input.account,data,value,blockNumber} as NativeCall,targetValue,invocation};
}
/** Read-only simulation. Never signs, broadcasts, or claims future success. */
export async function simulateNative(pub:PublicClient,d:NativeDeployment,call:NativeCall) {
  if(call.chainId!==d.chainId||call.to.toLowerCase()!==d.market.toLowerCase())throw new Error("Simulation deployment mismatch.");
  const blockNumber=await nativeBlock(pub,d);
  const request={account:call.account,to:call.to,data:call.data,value:call.value};
  const result=await pub.call({...request,blockNumber});
  // Estimate the same transaction against current RPC state. This is an
  // observation, not a guaranteed sufficient limit for later settlement.
  const gas=await pub.estimateGas(request);
  return {blockNumber,result:result.data??"0x",estimatedGas:gas};
}
