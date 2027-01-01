import { decodeFunctionResult, encodeFunctionResult, encodeFunctionData, getAddress, isAddress, keccak256, parseAbi, parseEventLogs, toHex, type Address, type Hex, type PublicClient } from "viem";

/** Native Market subset. Named issuance is optional on deployments predating actionTextLimits. */
export const nativeMarketAbi = parseAbi([
  "struct Order { uint256 quantity; uint256 price; uint256 minNetPerUnit; uint256 orderId; }",
  "struct Word { uint8 source; bytes32 value; }",
  "struct Spec { address target; bytes32 targetHash; bytes4 selector; Word[] words; uint256 minNumber; uint256 maxNumber; uint256 supply; uint256 maxUnits; bool consumable; uint64 deadline; uint256 valuePerUnit; address surplusTo; address policy; bytes32 policyHash; bytes policyConfig; }",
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
  "function purchase(uint256 id,address seller,uint256 quantity,uint256 orderId,uint64 validUntil,uint256 useUnits,address beneficiary,uint256 number) payable returns (uint256 receiptId)",
  "function buy(uint256 id,address seller,uint256 quantity,uint256 orderId,uint64 validUntil) payable",
  "function buyAndExecute(uint256 id,address seller,uint256 quantity,uint256 orderId,uint64 validUntil,uint256 useUnits,address beneficiary,uint256 number) payable returns (uint256 receiptId)",
  "function sell(uint256 id,address bidder,uint256 quantity,uint256 orderId,uint256 minNet,uint64 validUntil)",
  "function execute(uint256 id,uint256 quantity,address beneficiary,uint256 number) payable returns (uint256 receiptId)",
  "function sellers(uint256 id,uint256 cursor,uint256 limit) view returns (address[],uint256)",
  "function bidders(uint256 id,uint256 cursor,uint256 limit) view returns (address[],uint256)",
  "function ask(uint256 id,uint256 q,uint256 price,uint256 minNetPerUnit)",
  "function cancelAsk(uint256 id)",
  "function bid(uint256 id,uint256 q,uint256 price) payable",
  "function replaceBid(uint256 id,uint256 expectedOrderId,uint256 expectedRemaining,uint256 quantity,uint256 price) payable",
  "function cancelBid(uint256 id)",
  "function create(Spec spec,address owner) returns (uint256 id)",
  "function createAndAsk(Spec spec,address owner,uint256 price,uint256 minNetPerUnit) returns (uint256 id)",
  "function actionTextLimits() pure returns (uint256,uint256)",
  "function createNamed(Spec spec,address owner,string name,string description) returns (uint256 id)",
  "function createNamedAndAsk(Spec spec,address owner,uint256 price,uint256 minNetPerUnit,string name,string description) returns (uint256 id)",
  "function claimReceipt(uint256 id,address recipient)",
  "function receipts(uint256 id) view returns (uint256 actionId,address holder,address beneficiary,uint256 quantity,bytes32 resultHash)",
  "function sweepSurplus(uint256 id)",
  "function payments() view returns(address)",
  "function safeTransferFrom(address from,address to,uint256 id,uint256 value,bytes data)",
  "function safeBatchTransferFrom(address from,address to,uint256[] ids,uint256[] values,bytes data)",
  "function setApprovalForAll(address operator,bool approved)",
]);
export const nativeActionAbi = parseAbi([
  "struct Word { uint8 source; bytes32 value; }",
  "struct Spec { address target; bytes32 targetHash; bytes4 selector; Word[] words; uint256 minNumber; uint256 maxNumber; uint256 supply; uint256 maxUnits; bool consumable; uint64 deadline; uint256 valuePerUnit; address surplusTo; address policy; bytes32 policyHash; bytes policyConfig; }",
  "struct Context { address holder; address beneficiary; uint256 units; uint256 number; }",
  "struct Payout { address recipient; uint256 amount; }",
  "function issuer() view returns (address)",
  "function actionText() view returns (string name,string description)",
  "function spec() view returns (Spec)",
  "function commitment() view returns (bytes32)",
  "function executionValue(uint256 q) view returns (uint256)",
  "function preview(Context c) view returns (bytes)",
  "function requireAvailable() view",
  "function expired() view returns (bool)",
  "function salePayouts(uint256 q,uint256 gross) view returns (Payout[2])",
]);

export const nativePaymentsAbi = parseAbi([
  "function creditOf(address owner) view returns(uint256)",
  "function totalCredits() view returns(uint256)",
  "function depositFor(address to) payable",
  "function withdraw(address to,uint256 amount)",
  "function withdrawFor(address account)",
  "event Withdrawn(address indexed owner,address indexed recipient,uint256 amount)",
]);
export const nativeListingsAbi = parseAbi([
  "function market() view returns(address)",
  "function list(address nft,uint256 tokenId,uint16 expectedFeeBps,uint256 price,uint256 minimumNet) returns(uint256 id)",
]);
export const nativeNftPolicyAbi = parseAbi([
  "function market() view returns(address)",
  "function actionForToken(address collection,uint256 tokenId) view returns(uint256 id)",
]);
export type NativeIdentity = { address: Address; runtimeHash: Hex };
export type NativeDeployment = { sellerPayout?: boolean; chainId: number; market: Address; runtimeHash: Hex; nftPolicy?:NativeIdentity; nftListings?:NativeIdentity };
export type NativeCall = { chainId: number; to: Address; account: Address; data: Hex; value: bigint; blockNumber: bigint; destination?:"payments"|"nftListings" };
const MAX_UINT256 = (1n << 256n) - 1n;
const MAX_UINT160 = (1n << 160n) - 1n;
const MAX_UINT128 = (1n << 128n) - 1n;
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
export function nativeDeployment(chainId: string | undefined, market: string | undefined, runtimeHash: string | undefined, periphery?:{nftPolicy?:NativeIdentity;nftListings?:NativeIdentity}): NativeDeployment {
  if (!chainId || !/^[0-9]+$/.test(chainId) || ![1,11155111,31337].includes(Number(chainId))) throw new Error("Native Market chain is not configured.");
  if (!market || !isAddress(market) || market.toLowerCase() === ZERO) throw new Error("Native Market address is not configured.");
  if (!runtimeHash || !/^0x[0-9a-fA-F]{64}$/.test(runtimeHash) || BigInt(runtimeHash)===0n) throw new Error("Native Market runtime hash is not configured.");
  return { chainId: Number(chainId), market: getAddress(market), runtimeHash: runtimeHash.toLowerCase() as Hex, ...periphery };
}
export async function nativeBlock(pub: PublicClient, d: NativeDeployment) {
  if (await pub.getChainId() !== d.chainId) throw new Error("Wrong network for this native deployment.");
  // Read a fresh head after wallet transactions; viem's default block-number cache can lag receipts.
  const blockNumber = await pub.getBlockNumber({cacheTime:0});
  const code = await pub.getCode({ address: d.market, blockNumber });
  if (!code || code === "0x" || keccak256(code).toLowerCase() !== d.runtimeHash.toLowerCase())
    throw new Error("Native Market runtime identity does not match the configured deployment.");
  return blockNumber;
}
export async function knownAction(pub: PublicClient, d: NativeDeployment, id: bigint, blockNumber: bigint) {
  const expected = actionAddress(id);
  const canonical = await pub.readContract({ address:d.market,abi:nativeMarketAbi,functionName:"isAction",args:[id],blockNumber });
  if (!canonical) throw new Error("This ID is not a canonical action.");
  const actual = await pub.readContract({ address:d.market,abi:nativeMarketAbi,functionName:"actionOf",args:[id],blockNumber });
  if (actual.toLowerCase() !== expected.toLowerCase()) throw new Error("Action address and canonical ID disagree.");
  return actual;
}
// The previous tuple has the same spec() selector. Require canonical return
// bytes so a legacy deployment cannot shift the payment fields on decode.
async function readSpec(pub:PublicClient,action:Address,blockNumber:bigint) {
  const fn={abi:nativeActionAbi,functionName:"spec"} as const;
  const {data}=await pub.call({to:action,data:encodeFunctionData(fn),blockNumber});
  if(!data) throw new Error("Missing action terms.");
  const result=decodeFunctionResult({...fn,data});
  if(encodeFunctionResult({...fn,result})!==data.toLowerCase()) throw new Error("Incompatible action terms.");
  return result;
}
export function throttled(error: unknown): boolean {
  for (let i = 0; error && typeof error === "object" && i < 12; i++) {
    const e = error as { status?: number; code?: number; message?: string; cause?: unknown };
    if (e.status === 429 || e.code === 429) return true;
    // -32005 also covers range and response-size limits.
    if (e.code === -32005 && /rate[ -]?limit|too many requests/i.test(e.message ?? "")) return true;
    error = e.cause;
  }
  return false;
}

export async function inspectNativeAction(pub: PublicClient,d:NativeDeployment,id:bigint,account?:Address) {
  const blockNumber=await nativeBlock(pub,d);
  const action=await knownAction(pub,d,id,blockNumber);
  const [spec,issuer,commitment,supply,live,ask,bid,expired,balance]=await Promise.all([
    readSpec(pub,action,blockNumber),
    pub.readContract({address:action,abi:nativeActionAbi,functionName:"issuer",blockNumber}),
    pub.readContract({address:action,abi:nativeActionAbi,functionName:"commitment",blockNumber}),
    pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"totalSupply",args:[id],blockNumber}),
    pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"live",args:[id],blockNumber}),
    pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"bestAsk",args:[id],blockNumber}),
    pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"bestBid",args:[id],blockNumber}),
    pub.readContract({address:action,abi:nativeActionAbi,functionName:"expired",blockNumber}),
    account ? pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"balanceOf",args:[account,id],blockNumber}) : Promise.resolve(null),
  ]);
  // A successful no-policy check verifies code identity only, not external authority.
  let availability:"unknown"|"policy-check-passed"|"check-failed-or-unavailable"="unknown";
  try {
    await pub.readContract({address:action,abi:nativeActionAbi,functionName:"requireAvailable",blockNumber});
    if (spec.policy.toLowerCase()!==ZERO) availability="policy-check-passed";
  } catch (error) {
    if (throttled(error)) throw error;
    availability="check-failed-or-unavailable";
  }
  return {chainId:d.chainId,market:d.market,blockNumber,id,action,spec,issuer,commitment,supply,live,ask,bid,expired,balance,availability};
}
export type NativeInspection=Awaited<ReturnType<typeof inspectNativeAction>>;
export function positive(n:bigint){if(n<=0n||n>MAX_UINT256)throw new Error("Quantity must be positive.");}
export function deadlineCheck(n:bigint){if(n<0n||n>MAX_UINT64)throw new Error("Invalid transaction deadline.");}
export function nativeBuyData(input:{id:bigint;seller:Address;quantity:bigint;orderId:bigint;deadline:bigint;useUnits?:bigint;beneficiary?:Address;number?:bigint}, sellerPayout = false) {
  actionAddress(input.id);positive(input.quantity);positive(input.orderId);deadlineCheck(input.deadline);
  const order = [input.id, input.seller, input.quantity, input.orderId, input.deadline] as const;
  if (input.useUnits === undefined) {
    return sellerPayout
      ? encodeFunctionData({abi:nativeMarketAbi,functionName:"purchase",args:[...order, 0n, ZERO, 0n]})
      : encodeFunctionData({abi:nativeMarketAbi,functionName:"buy",args:order});
  }
  positive(input.useUnits);
  if(input.useUnits>input.quantity||!input.beneficiary||input.number===undefined)throw new Error("Invalid combined execution.");
  return encodeFunctionData({abi:nativeMarketAbi,functionName:sellerPayout ? "purchase" : "buyAndExecute",args:[...order,input.useUnits,input.beneficiary,input.number]});
}
export async function planNativeBuy(pub:PublicClient,d:NativeDeployment,input:{id:bigint;account:Address;seller:Address;quantity:bigint;orderId:bigint;expectedGross:bigint;deadline:bigint;useUnits?:bigint;beneficiary?:Address;number?:bigint}) {
  const data=nativeBuyData(input, d.sellerPayout);
  const blockNumber=await nativeBlock(pub,d);
  const action=await knownAction(pub,d,input.id,blockNumber);
  const [gross,net,orderId]=await pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"quoteBuy",args:[input.id,input.seller,input.account,input.quantity],account:input.account,blockNumber});
  if(orderId!==input.orderId||gross!==input.expectedGross)throw new Error("Quote changed. Inspect the order again.");
  const {spec,deductions}=await readTradeTerms(pub,d,action,input.quantity,gross,net,input.account,blockNumber);
  let executionValue=0n;let invocation:Hex|undefined;
  if(input.useUnits!==undefined){
    executionValue=await pub.readContract({address:action,abi:nativeActionAbi,functionName:"executionValue",args:[input.useUnits],blockNumber});
    invocation=await pub.readContract({address:action,abi:nativeActionAbi,functionName:"preview",args:[{holder:input.account,beneficiary:input.beneficiary!,units:input.useUnits,number:input.number!}],blockNumber});
  }
  const call:NativeCall={chainId:d.chainId,to:d.market,account:input.account,data,value:gross+executionValue,blockNumber};
  const unitsUsed=input.useUnits??0n;
  return {call,gross,net,orderId,executionValue,invocation,deductions,
    position:{spec,holder:input.account,unitsUsed,unitsRetained:input.quantity-(spec.consumable?unitsUsed:0n),
      beneficiary:input.beneficiary,seller:input.seller}};

}
export async function planNativeExecution(pub:PublicClient,d:NativeDeployment,input:{id:bigint;account:Address;quantity:bigint;beneficiary:Address;number:bigint}) {
  positive(input.quantity);
  const blockNumber=await nativeBlock(pub,d);
  const action=await knownAction(pub,d,input.id,blockNumber);
  const value=await pub.readContract({address:action,abi:nativeActionAbi,functionName:"executionValue",args:[input.quantity],blockNumber});
  const invocation=await pub.readContract({address:action,abi:nativeActionAbi,functionName:"preview",args:[{holder:input.account,beneficiary:input.beneficiary,units:input.quantity,number:input.number}],blockNumber});
  const data=encodeFunctionData({abi:nativeMarketAbi,functionName:"execute",args:[input.id,input.quantity,input.beneficiary,input.number]});
  const spec=await readSpec(pub,action,blockNumber);
  return {call:{chainId:d.chainId,to:d.market,account:input.account,data,value,blockNumber} as NativeCall,
    executionValue:value,invocation,
    position:{spec,holder:input.account,unitsUsed:input.quantity,beneficiary:input.beneficiary}};
}
/** Read-only simulation. Never signs, broadcasts, or claims future success. */
export async function simulateNative(pub:PublicClient,d:NativeDeployment,call:NativeCall) {
  if(call.chainId!==d.chainId)throw new Error("Simulation deployment mismatch.");
  const blockNumber=await nativeBlock(pub,d);
  const destination=call.destination==="payments"?await paymentsAddress(pub,d,blockNumber):call.destination==="nftListings"?await verifiedListings(pub,d,blockNumber):d.market;
  if(call.to.toLowerCase()!==destination.toLowerCase())throw new Error("Simulation deployment mismatch.");
  const request={account:call.account,to:call.to,data:call.data,value:call.value};
  const result=await pub.call({...request,blockNumber});
  // Estimate the same transaction against current RPC state. This is an
  // observation, not a guaranteed sufficient limit for later settlement.
  const gas=await pub.estimateGas(request);
  return {blockNumber,result:result.data??"0x",estimatedGas:gas};
}

// Addresses nobody controls, used only inside simulations.
const placeholder=(label:string)=>getAddress("0x"+keccak256(toHex("market.simulation."+label)).slice(-40));

/**
 * Test a listed Action for a buyer who hasn't connected or chosen anything. A placeholder wallet stands in, so
 * a failure is a warning, not proof. Skips calls that depend on the holder or a chosen number: some need a
 * value no sample would hit, such as a recent block hash.
 */
export async function testNativePurchase(pub:PublicClient,d:NativeDeployment,info:Pick<NativeInspection,"id"|"spec"|"ask"|"live"|"blockNumber">):Promise<"works"|"fails"|"unknown"> {
  const {id,spec,blockNumber}=info;
  const [seller,ask]=info.ask;
  if(!info.live||!ask.orderId||spec.minNumber!==spec.maxNumber||spec.words.some(w=>w.source===2))return "unknown";
  const buyer=placeholder("buyer");
  try {
    const [block]=await pub.simulateBlocks({blockNumber,blocks:[{
      stateOverrides:[{address:buyer,balance:MAX_UINT128}],
      calls:[{account:buyer,to:d.market,value:ask.price+spec.valuePerUnit,data:nativeBuyData({id,seller,quantity:1n,
        orderId:ask.orderId,deadline:0n,useUnits:1n,beneficiary:buyer,number:spec.minNumber}, d.sellerPayout)}],
    }]});
    return block!.calls[0]?.status==="success"?"works":"fails";
  } catch { return "unknown"; }
}

const movementAbi=parseAbi([
  "event Transfer(address indexed from,address indexed to,uint256 indexed id)",
  "event TransferSingle(address indexed operator,address indexed from,address indexed to,uint256 id,uint256 value)",
  "event TransferBatch(address indexed operator,address indexed from,address indexed to,uint256[] ids,uint256[] values)",
]);
const amountAbi=parseAbi(["event Transfer(address indexed from,address indexed to,uint256 value)"]);
const creditAbi=parseAbi(["event Credited(address indexed source,address indexed recipient,uint256 amount)"]);
const tokenAbi=parseAbi(["function symbol() view returns(string)","function decimals() view returns(uint8)"]);
// Nodes report plain ETH transfers as Transfer logs from one of these, never from a real contract.
const ethLogs=["0xfffffffffffffffffffffffffffffffffffffffe","0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"];

export type NativeMove={
  kind:"nft"|"tokens"|"eth"|"balance";holder:Address;
  /** Negative only for the account that signs. */
  amount:bigint;token?:Address;id?:bigint;symbol?:string;decimals?:number};
export type NativeOutcome={moves:NativeMove[];ethTraced:boolean};

/**
 * What the reviewed transaction would move, from its own simulated logs. Leaves out the purchase itself:
 * the unit, the price and the Action's balance. Contracts write their own logs, so a dishonest one can
 * still misreport its own tokens. Undefined means the preview could not run.
 */
export async function previewNativeOutcome(pub:PublicClient,d:NativeDeployment,call:NativeCall,action:Address,blockNumber:bigint):Promise<NativeOutcome|undefined> {
  const from=placeholder("trace.from"),to=placeholder("trace.to");
  try {
    const payments=await paymentsAddress(pub,d,blockNumber);
    const [block]=await pub.simulateBlocks({blockNumber,traceTransfers:true,blocks:[{
      stateOverrides:[{address:from,balance:MAX_UINT128}],
      // A known transfer first. If its log is missing, this node doesn't report ETH.
      calls:[{account:from,to,value:1n},{account:call.account,to:call.to,data:call.data,value:call.value}],
    }]});
    const [probe,result]=block!.calls;
    if(!result||result.status!=="success")return;
    const ethLog=ethLogs.find(a=>probe?.logs?.some(l=>l.address.toLowerCase()===a));
    const logs=result.logs??[];
    const real=logs.filter(l=>!ethLogs.includes(l.address.toLowerCase()));
    const same=(a:Address,b:Address)=>a.toLowerCase()===b.toLowerCase();
    const internal=(a:Address)=>[ZERO,action,d.market,payments].some(b=>same(a,b as Address));
    const net=new Map<string,NativeMove>();
    const add=(kind:NativeMove["kind"],holder:Address,amount:bigint,token?:Address,id?:bigint)=>{
      const key=[kind,holder,token,id].join(":").toLowerCase();
      const move=net.get(key)??{kind,holder,amount:0n,token,id};
      move.amount+=amount;net.set(key,move);
    };
    const pass=(kind:NativeMove["kind"],a:Address,b:Address,amount:bigint,token?:Address,id?:bigint)=>{
      add(kind,a,-amount,token,id);add(kind,b,amount,token,id);
    };
    for(const l of parseEventLogs({abi:movementAbi,logs:real})){
      const unit=(id:bigint)=>same(l.address,d.market)&&id===BigInt(action);
      if(l.eventName==="Transfer")pass("nft",l.args.from,l.args.to,1n,l.address,l.args.id);
      else if(l.eventName==="TransferSingle"){if(!unit(l.args.id))pass("nft",l.args.from,l.args.to,l.args.value,l.address,l.args.id);}
      else l.args.ids.forEach((id,i)=>{if(!unit(id))pass("nft",l.args.from,l.args.to,l.args.values[i]??0n,l.address,id);});
    }
    for(const l of parseEventLogs({abi:amountAbi,logs:real}))pass("tokens",l.args.from,l.args.to,l.args.value,l.address);
    if(ethLog){
      // The signer's payment is already the total. Anything beyond it came back.
      add("eth",call.account,call.value);
      for(const l of parseEventLogs({abi:amountAbi,logs:logs.filter(l=>l.address.toLowerCase()===ethLog)}))
        pass("eth",l.args.from,l.args.to,l.args.value);
    }
    for(const l of parseEventLogs({abi:creditAbi,logs:real}))
      if(same(l.address,payments)&&!same(l.args.source,d.market))add("balance",l.args.recipient,l.args.amount);
    const moves=[...net.values()].filter(m=>!internal(m.holder)&&(m.amount>0n||(m.amount<0n&&same(m.holder,call.account))));
    for(const token of new Set(moves.filter(m=>m.kind==="tokens").map(m=>m.token!))){
      const read={address:token,abi:tokenAbi,blockNumber} as const;
      const [symbol,decimals]=await Promise.all([
        pub.readContract({...read,functionName:"symbol"}),pub.readContract({...read,functionName:"decimals"}),
      ]).catch(()=>[undefined,undefined]);
      for(const m of moves)if(m.token===token&&symbol&&/^[\x21-\x7e]{1,12}$/.test(symbol)){m.symbol=symbol;m.decimals=decimals;}
    }
    return {moves,ethTraced:!!ethLog};
  } catch { return; }
}

/**
 * Create the reviewed Action and use one unit in a single simulated block. Nothing is sent.
 * A result covers only the sampled inputs at this block. When the holder chooses a number, "fails" can mean
 * only that the samples were wrong. "unknown" means the test itself could not run.
 */
export async function testNativeUse(pub:PublicClient,input:{create:NativeCall;id:bigint;owner:Address;spec:NativeSpec;blockNumber:bigint}):Promise<"works"|"fails"|"unknown"> {
  const {create,id,owner,spec}=input;
  // The holder picks the number. One acceptable value is enough, so try both ends of a finite range.
  const numbers=spec.maxNumber===spec.minNumber||spec.maxNumber===MAX_UINT256?[spec.minNumber]:[spec.minNumber,spec.maxNumber];
  const uses=numbers.map(number=>({account:owner,to:create.to,value:spec.valuePerUnit,
    data:encodeFunctionData({abi:nativeMarketAbi,functionName:"execute",args:[id,1n,owner,number]})}));
  try {
    const [block]=await pub.simulateBlocks({blockNumber:input.blockNumber,blocks:[{
      // The holder's ETH is the buyer's concern. Test the call itself.
      stateOverrides:[{address:owner,balance:MAX_UINT128}],
      calls:[{account:create.account,to:create.to,data:create.data,value:create.value},...uses],
    }]});
    const [created,...results]=block!.calls;
    if(created?.status!=="success"||results.length!==uses.length)return "unknown";
    return results.some(r=>r.status==="success")?"works":"fails";
  } catch { return "unknown"; }
}

export type NativeSpec=NativeInspection["spec"];
export type NativeOrder=NativeInspection["ask"][1];
export type NativeDeduction={recipient:Address;amount:bigint;label:string};
// Retained units are from this acquisition only, excluding any pre-existing balance.
export type NativePosition={
  spec:NativeSpec;
  holder:Address;
  unitsUsed:bigint;
  unitsRetained?:bigint;
  beneficiary?:Address;
  seller?:Address;
};
export type NativePlan={call:NativeCall;bidEscrow?:bigint;position?:NativePosition;gross?:bigint;net?:bigint;orderId?:bigint;executionValue?:bigint;invocation?:Hex;deductions?:NativeDeduction[];refund?:bigint;refundTo?:Address;credit?:bigint;description?:string};
export function optionalNativeIdentity(address:string|undefined,hash:string|undefined):NativeIdentity|undefined {
  if(!address&&!hash)return undefined;
  if(!address||!isAddress(address)||address.toLowerCase()===ZERO||!hash||!/^0x[0-9a-fA-F]{64}$/.test(hash)||BigInt(hash)===0n)
    throw new Error("Incomplete periphery deployment identity.");
  return {address:getAddress(address),runtimeHash:hash.toLowerCase() as Hex};
}
async function verifyCode(pub:PublicClient,identity:NativeIdentity,blockNumber:bigint){
  const code=await pub.getCode({address:identity.address,blockNumber});
  if(!code||code==="0x"||keccak256(code).toLowerCase()!==identity.runtimeHash.toLowerCase())throw new Error("Periphery runtime identity differs from the configured deployment.");
}
export async function verifiedListings(pub:PublicClient,d:NativeDeployment,blockNumber:bigint){
  if(!d.nftListings)throw new Error("Configure the approved NFT listing helper first.");
  await verifyCode(pub,d.nftListings,blockNumber);
  const market=await pub.readContract({address:d.nftListings.address,abi:nativeListingsAbi,functionName:"market",blockNumber});
  if(market.toLowerCase()!==d.market.toLowerCase())throw new Error("NFT helper is bound to a different Market.");
  return d.nftListings.address;
}
export async function paymentsAddress(pub:PublicClient,d:NativeDeployment,blockNumber:bigint){
  return pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"payments",blockNumber});
}
export async function nativeDeductions(pub:PublicClient,d:NativeDeployment,action:Address,q:bigint,gross:bigint,net:bigint,account:Address,blockNumber:bigint):Promise<NativeDeduction[]>{
  return (await readTradeTerms(pub,d,action,q,gross,net,account,blockNumber)).deductions;
}

async function readTradeTerms(pub:PublicClient,d:NativeDeployment,action:Address,q:bigint,gross:bigint,net:bigint,account:Address,blockNumber:bigint){
  const spec=await readSpec(pub,action,blockNumber);
  const payouts=await pub.readContract({address:action,abi:nativeActionAbi,functionName:"salePayouts",args:[q,gross],account,blockNumber});
  if(payouts.reduce((sum,p)=>sum+p.amount,net)!==gross)throw new Error("Policy deductions differ from the selected order quote. Refresh.");
  const canonical=d.nftPolicy&&spec.policy.toLowerCase()===d.nftPolicy.address.toLowerCase()&&spec.policyHash.toLowerCase()===d.nftPolicy.runtimeHash.toLowerCase();
  if(canonical){
    await verifyCode(pub,d.nftPolicy!,blockNumber);
    const m=await pub.readContract({address:d.nftPolicy!.address,abi:nativeNftPolicyAbi,functionName:"market",blockNumber});
    if(m.toLowerCase()!==d.market.toLowerCase())throw new Error("NFT policy Market binding differs.");
  }
  const deductions=payouts.map((p,i)=>({recipient:p.recipient,amount:p.amount,label:canonical?(i===0?"Market fee":"Royalty"):"Policy deduction "+(i+1)})).filter(p=>p.amount!==0n);
  return {spec,deductions};
}
export async function nativeOrders(pub:PublicClient,d:NativeDeployment,id:bigint,side:"ask"|"bid",cursor=0n){
  const blockNumber=await nativeBlock(pub,d);
  await knownAction(pub,d,id,blockNumber);
  const [makers,next]=side==="ask"?
    await pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"sellers",args:[id,cursor,64n],blockNumber}):
    await pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"bidders",args:[id,cursor,64n],blockNumber});
  const rows=await Promise.all(makers.map(async maker=>({maker,order:await nativeOrderAt(pub,d,id,side,maker,blockNumber)})));
  return {blockNumber,rows,next};
}
export async function nativeOrderAt(pub:PublicClient,d:NativeDeployment,id:bigint,side:"ask"|"bid",maker:Address,blockNumber:bigint){
  return side==="ask"?
    pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"askOf",args:[id,maker],blockNumber}):
    pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"bidOf",args:[id,maker],blockNumber});
}
export async function nativeOrder(pub:PublicClient,d:NativeDeployment,id:bigint,side:"ask"|"bid",maker:Address){
  const blockNumber=await nativeBlock(pub,d);
  await knownAction(pub,d,id,blockNumber);
  return {maker,order:await nativeOrderAt(pub,d,id,side,maker,blockNumber),blockNumber};
}
export async function planNativeSell(pub:PublicClient,d:NativeDeployment,input:{id:bigint;account:Address;bidder:Address;quantity:bigint;orderId:bigint;expectedGross:bigint;minNet:bigint;deadline:bigint}):Promise<NativePlan>{
  positive(input.quantity);positive(input.orderId);deadlineCheck(input.deadline);
  const blockNumber=await nativeBlock(pub,d);
  const action=await knownAction(pub,d,input.id,blockNumber);
  const [gross,net,orderId]=await pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"quoteSell",args:[input.id,input.account,input.bidder,input.quantity],account:input.account,blockNumber});
  if(orderId!==input.orderId||gross!==input.expectedGross)throw new Error("Selected bid changed. Refresh.");
  if(input.minNet>net)throw new Error("Quoted proceeds are below the selected minimum.");
  const deductions=await nativeDeductions(pub,d,action,input.quantity,gross,net,input.account,blockNumber);
  return {call:{chainId:d.chainId,to:d.market,account:input.account,data:encodeFunctionData({abi:nativeMarketAbi,functionName:"sell",args:[input.id,input.bidder,input.quantity,input.orderId,input.minNet,input.deadline]}),value:0n,blockNumber},gross,net,orderId,deductions};
}
export async function inspectNativeReceipt(pub:PublicClient,d:NativeDeployment,id:bigint,account?:Address){
  if(id<=MAX_UINT160||id>MAX_UINT256)throw new Error("Enter a historical receipt ID.");
  const blockNumber=await nativeBlock(pub,d);
  const [source,holder,beneficiary,quantity,resultHash]=await pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"receipts",args:[id],blockNumber});
  if(source===0n)throw new Error("Unknown receipt.");
  const supply=await pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"totalSupply",args:[id],blockNumber});
  const balance=account?await pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"balanceOf",args:[account,id],blockNumber}):null;
  return {id,source,holder,beneficiary,quantity,resultHash,supply,balance,blockNumber};
}
// The contract reads the entire balance at inclusion. This check protects the preview
// against stale or empty credit, without offering an amount or redirect parameter.
export function nativePayoutData(owner:Address,expectedCredit:bigint,credit:bigint){
  if(getAddress(owner)===ZERO)throw new Error("Invalid payout account.");
  if(credit<=0n)throw new Error("No credit remains. Check recent payouts.");
  if(credit!==expectedCredit)throw new Error("The available credit changed. Review the new amount.");
  return encodeFunctionData({abi:nativePaymentsAbi,functionName:"withdrawFor",args:[owner]});
}
export function registeredAction(pub:PublicClient,d:NativeDeployment,owner:Address,blockNumber:bigint){
  return pub.readContract({address:d.market,abi:nativeMarketAbi,functionName:"isAction",args:[BigInt(owner)],blockNumber});
}
export async function inspectNativeCredits(pub:PublicClient,d:NativeDeployment,owner:Address){
  const blockNumber=await nativeBlock(pub,d);
  const payments=await paymentsAddress(pub,d,blockNumber);
  const credit=await pub.readContract({address:payments,abi:nativePaymentsAbi,functionName:"creditOf",args:[owner],blockNumber});
  return {payments,owner,credit,blockNumber};
}
export async function discoverNativeNFT(pub:PublicClient,d:NativeDeployment,collection:Address,tokenId:bigint){
  if(!d.nftPolicy)throw new Error("Configure the approved NFT policy first.");
  const blockNumber=await nativeBlock(pub,d);
  await verifyCode(pub,d.nftPolicy,blockNumber);
  const market=await pub.readContract({address:d.nftPolicy.address,abi:nativeNftPolicyAbi,functionName:"market",blockNumber});
  if(market.toLowerCase()!==d.market.toLowerCase())throw new Error("NFT policy Market binding differs.");
  const id=await pub.readContract({address:d.nftPolicy.address,abi:nativeNftPolicyAbi,functionName:"actionForToken",args:[collection,tokenId],blockNumber});
  return {id,blockNumber};
}

export type ActionText = { name: string; description: string };
export const actionTextLimits = { name: 96, description: 512 } as const;
export const textBytes = (text: string) => new TextEncoder().encode(text).length;

/** Preserve the exact reviewed text. Encoding unpaired surrogates would silently replace them. */
export function validateActionText({ name, description }: ActionText) {
  if (typeof name !== "string" || !/[^\s\p{Default_Ignorable_Code_Point}\u2800]/u.test(name))
    throw new Error("Enter an Action name or leave both fields empty.");
  const invalid = /^\ufeff|[\p{Cs}\p{Bidi_Control}\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]/u;
  if (typeof description !== "string" || invalid.test(name) || name.includes("\n") || invalid.test(description))
    throw new Error("Use plain text without control characters. Only descriptions can contain line breaks.");
  if (textBytes(name) > actionTextLimits.name || textBytes(description) > actionTextLimits.description)
    throw new Error("Use at most 96 UTF-8 bytes for the name and 512 for the description.");
}

type CreateOperation={kind:"create"|"createAndAsk";spec:NativeSpec;owner:Address;price:bigint;minNet:bigint;text?:ActionText};
export function nativeCreateData({kind, spec, owner, price, minNet, text}: CreateOperation) {
  requireCurrentTerms(spec);
  positive(spec.supply);
  if (minNet > price) throw new Error("Minimum proceeds exceed price.");
  const abi = nativeMarketAbi;
  if (text !== undefined) {
    validateActionText(text);
    return kind === "create"
      ? encodeFunctionData({abi, functionName:"createNamed", args:[spec, owner, text.name, text.description]})
      : encodeFunctionData({abi, functionName:"createNamedAndAsk", args:[spec, owner, price, minNet, text.name, text.description]});
  }
  return kind === "create"
    ? encodeFunctionData({abi, functionName:"create", args:[spec, owner]})
    : encodeFunctionData({abi, functionName:"createAndAsk", args:[spec, owner, price, minNet]});
}
export type NativeOperation=
  |CreateOperation
  |{kind:"ask";id:bigint;quantity:bigint;price:bigint;minNet:bigint}
  |{kind:"bid";id:bigint;quantity:bigint;price:bigint}
  |{kind:"replaceBid";id:bigint;expectedOrderId:bigint;expectedRemaining:bigint;quantity:bigint;price:bigint}
  |{kind:"cancelAsk"|"cancelBid"|"sweepSurplus";id:bigint}
  |{kind:"claimReceipt";id:bigint;recipient:Address}
  |{kind:"transfer";id:bigint;quantity:bigint;recipient:Address;from:Address}
  |{kind:"batchTransfer";ids:bigint[];quantities:bigint[];recipient:Address;from:Address}
  |{kind:"approval";operator:Address;approved:boolean}
  |{kind:"deposit"|"withdraw";recipient:Address;amount:bigint}
  |{kind:"withdrawFor";owner:Address;expectedCredit:bigint;payments:NativeIdentity}
  |{kind:"listNFT";collection:Address;tokenId:bigint;feeBps:number;price:bigint;minNet:bigint};
const checkedProduct=(a:bigint,b:bigint)=>{
  const result=a*b;
  if(a<0n||b<0n||result>MAX_UINT256)throw new Error("Amount is outside uint256.");
  return result;
};
export async function planNativeOperation(pub:PublicClient,d:NativeDeployment,account:Address,op:NativeOperation):Promise<NativePlan>{
  const blockNumber=await nativeBlock(pub,d);
  const call=(data:Hex,value=0n,to=d.market,destination?:NativeCall["destination"]):NativeCall=>({chainId:d.chainId,account,to,data,value,blockNumber,...(destination?{destination}:{})});
  if(op.kind==="create"||op.kind==="createAndAsk"){
    const data=nativeCreateData(op);
    return {call:call(data),position:{spec:op.spec,holder:op.owner,unitsUsed:0n},description:"Creation sends no ETH. Verify application permissions separately."};
  }
  if(op.kind==="withdrawFor"){
    const to=await paymentsAddress(pub,d,blockNumber);
    if(to.toLowerCase()!==op.payments.address.toLowerCase())throw new Error("Payments does not match this Market.");
    await verifyCode(pub,op.payments,blockNumber);
    const owner=getAddress(op.owner);
    if([ZERO,to,d.market].some(a=>a.toLowerCase()===owner.toLowerCase()))throw new Error("Invalid payout account.");
    if(await registeredAction(pub,d,owner,blockNumber))throw new Error("Only the holder can use this Action’s credit.");
    const credit=await pub.readContract({address:to,abi:nativePaymentsAbi,functionName:"creditOf",args:[owner],blockNumber});
    const data=nativePayoutData(owner,op.expectedCredit,credit);
    return {call:call(data,0n,to,"payments"),credit,description:"Pay the account its full credit. You pay gas only."};
  }
  if(op.kind==="deposit"||op.kind==="withdraw"){
    const to=await paymentsAddress(pub,d,blockNumber);
    const credit=await pub.readContract({address:to,abi:nativePaymentsAbi,functionName:"creditOf",args:[account],blockNumber});
    const data=op.kind==="deposit"?encodeFunctionData({abi:nativePaymentsAbi,functionName:"depositFor",args:[op.recipient]}):encodeFunctionData({abi:nativePaymentsAbi,functionName:"withdraw",args:[op.recipient,op.amount]});
    return {call:call(data,op.kind==="deposit"?op.amount:0n,to,"payments"),credit,description:"Current settled credit of the authenticated caller."};
  }
  if(op.kind==="listNFT"){
    const to=await verifiedListings(pub,d,blockNumber);
    if(!Number.isInteger(op.feeBps)||op.feeBps<0||op.feeBps>100||op.minNet>op.price)throw new Error("Invalid fee or minimum proceeds.");
    return {call:call(encodeFunctionData({abi:nativeListingsAbi,functionName:"list",args:[op.collection,op.tokenId,op.feeBps,op.price,op.minNet]}),0n,to,"nftListings"),description:"Requires existing exact-token approval to the configured helper. NFT deposit and listing are atomic."};
  }
  if(op.kind==="approval")return {call:call(encodeFunctionData({abi:nativeMarketAbi,functionName:"setApprovalForAll",args:[op.operator,op.approved]})),description:"Standard transfer approval only. It does not authorize exercise."};
  if(op.kind==="batchTransfer"){
    if(op.ids.length===0||op.ids.length!==op.quantities.length)throw new Error("Provide matching ID and quantity arrays.");
    return {call:call(encodeFunctionData({abi:nativeMarketAbi,functionName:"safeBatchTransferFrom",args:[op.from,op.recipient,op.ids,op.quantities,"0x"]})),description:"Standard ERC1155 batch transfer. The underlying actions are not executed."};
  }
  if(op.kind==="transfer"){
    return {call:call(encodeFunctionData({abi:nativeMarketAbi,functionName:"safeTransferFrom",args:[op.from,op.recipient,op.id,op.quantity,"0x"]})),description:"Standard ERC1155 transfer. The underlying action is not executed."};
  }
  if(op.kind==="claimReceipt"){
    if(op.id<=MAX_UINT160)throw new Error("Select a receipt ID.");
    return {call:call(encodeFunctionData({abi:nativeMarketAbi,functionName:"claimReceipt",args:[op.id,op.recipient]})),description:"Independent optional receipt claim. Failed acceptance cannot undo earlier exercise."};
  }
  if(!("id" in op))throw new Error("Unknown native operation.");
  const action=await knownAction(pub,d,op.id,blockNumber);
  switch(op.kind){
    case "ask":
      positive(op.quantity);if(op.minNet>op.price)throw new Error("Minimum proceeds exceed price.");
      return {call:call(encodeFunctionData({abi:nativeMarketAbi,functionName:"ask",args:[op.id,op.quantity,op.price,op.minNet]})),gross:checkedProduct(op.quantity,op.price),description:"Creates or replaces the caller's ask."};
    case "bid":
      positive(op.quantity);positive(op.price);
      return {call:call(encodeFunctionData({abi:nativeMarketAbi,functionName:"bid",args:[op.id,op.quantity,op.price]}),checkedProduct(op.quantity,op.price)),description:"Exact funded standing bid. External permission state can change before acceptance."};
    case "replaceBid":{
      positive(op.quantity);positive(op.price);
      const current=await nativeOrderAt(pub,d,op.id,"bid",account,blockNumber);
      // A partial fill changes the quantity without changing the order ID.
      if(current.orderId===0n||current.orderId!==op.expectedOrderId||current.quantity!==op.expectedRemaining)
        throw new Error("Bid changed. Review the remaining quantity and select the bid again.");
      const previous=checkedProduct(current.quantity,current.price);
      const bidEscrow=checkedProduct(op.quantity,op.price);
      const increase=bidEscrow>previous?bidEscrow-previous:0n;
      const refund=previous>bidEscrow?previous-bidEscrow:0n;
      const data=encodeFunctionData({abi:nativeMarketAbi,functionName:"replaceBid",
        args:[op.id,op.expectedOrderId,op.expectedRemaining,op.quantity,op.price]});
      return {call:call(data,increase),orderId:op.expectedOrderId,bidEscrow,refund,refundTo:account,
        description:"The replacement has a new order ID and loses the previous bid’s priority."};
    }
    case "cancelAsk":
      return {call:call(encodeFunctionData({abi:nativeMarketAbi,functionName:"cancelAsk",args:[op.id]})),description:"Removes only the caller's ask."};
    case "cancelBid":{
      const order=await nativeOrderAt(pub,d,op.id,"bid",account,blockNumber);
      return {call:call(encodeFunctionData({abi:nativeMarketAbi,functionName:"cancelBid",args:[op.id]})),refund:checkedProduct(order.quantity,order.price),refundTo:account,description:"Unused escrow becomes settled credit."};
    }
    case "sweepSurplus":{
      const spec=await readSpec(pub,action,blockNumber);
      const balance=await pub.getBalance({address:action,blockNumber});
      return {call:call(encodeFunctionData({abi:nativeMarketAbi,functionName:"sweepSurplus",args:[op.id]})),refund:balance,refundTo:spec.surplusTo,description:"The entire Action balance becomes settled credit for the fixed surplus recipient."};
    }
    default:throw new Error("Unknown native operation.");
  }
}
function requireCurrentTerms(spec:object) {
  if("name" in spec || "description" in spec || "text" in spec)
    throw new Error("Supply the Action name and description separately from the execution specification.");
  if("cancelable" in spec)
    throw new Error("Legacy cancelable field is unsupported. Rebuild the terms for the current Market.");
  if("backingPerUnit" in spec || "backingSpentPerUnit" in spec || "refundTo" in spec)
    throw new Error("Legacy payment fields are unsupported. Rebuild the terms for caller-funded execution.");
}
export function parseNativeSpec(json:string):NativeSpec{
  const x=JSON.parse(json) as Record<string,unknown>;
  requireCurrentTerms(x);
  const str=(name:string)=>{if(typeof x[name]!=="string")throw new Error(name+" must be a string.");return x[name] as string;};
  const integer=(name:string)=>uintText(str(name));
  const address=(name:string)=>getAddress(str(name));
  const hex=(name:string,bytes?:number):Hex=>{const v=str(name);if(!/^0x(?:[0-9a-fA-F]{2})*$/.test(v)||(bytes!==undefined&&v.length!==2+2*bytes))throw new Error(name+" has an invalid hex length.");return v as Hex;};
  const boolean=(name:string)=>{if(typeof x[name]!=="boolean")throw new Error(name+" must be boolean.");return x[name] as boolean;};
  if(!Array.isArray(x.words)||x.words.length>8)throw new Error("Provide at most eight word objects.");
  const words=x.words.map((w:Record<string,unknown>)=>{if(!Number.isInteger(w.source)||Number(w.source)<0||Number(w.source)>5||typeof w.value!=="string"||!/^0x[0-9a-fA-F]{64}$/.test(w.value))throw new Error("Invalid word.");return {source:Number(w.source),value:w.value as Hex};});
  const deadline=uintText(str("deadline"),MAX_UINT64);
  return {target:address("target"),targetHash:hex("targetHash",32),selector:hex("selector",4),words,minNumber:integer("minNumber"),maxNumber:integer("maxNumber"),supply:integer("supply"),maxUnits:integer("maxUnits"),consumable:boolean("consumable"),deadline,valuePerUnit:integer("valuePerUnit"),surplusTo:address("surplusTo"),policy:address("policy"),policyHash:hex("policyHash",32),policyConfig:hex("policyConfig")};
}
