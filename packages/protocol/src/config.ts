// Codecs for owned orders (ripe0x/market D514). An order commits an `OrderSpec` (action, deadline,
// config) and is owned through its Actions token; the action-specific `config` and each execution
// `input` are opaque `bytes`. The struct shapes for the action configs are DERIVED FROM THE
// CONTRACT AST (src/configStructs.gen.ts, written by scripts/gen-abis.ts from `forge build --ast`),
// so a protocol struct change breaks this file's typecheck instead of drifting silently. `Quote` and
// `OrderSpec` are taken from ordinary ABI function signatures.
import {
  decodeAbiParameters,
  encodeAbiParameters,
  getAbiItem,
  keccak256,
  type AbiParameterToPrimitiveType,
  type Address,
  type Hex,
} from "viem";
import { exchangeActionAbi, marketAbi } from "./abis";
import {
  bidConfigParam, coveredConfigParam, reservedConfigParam, saleConfigParam, scheduleParam,
} from "./configStructs.gen";

export { bidConfigParam, coveredConfigParam, reservedConfigParam, saleConfigParam, scheduleParam };

// ---- enums (match the Solidity enums; numeric values are part of the ABI) ----
export const Side = { Sale: 0, Bid: 1 } as const;
export type Side = (typeof Side)[keyof typeof Side];
export enum OrderState { None, Live, Completed, Canceled, Expired }
export enum Phase { Idle, Activating, Executing, Releasing, Withdrawing }

// ---- OrderSpec (from Market.create) and Quote (from ExchangeAction.quote): ABI-derived ----
export const orderSpecParam = getAbiItem({ abi: marketAbi, name: "create" }).inputs[0];
export type OrderSpec = AbiParameterToPrimitiveType<typeof orderSpecParam>;
export const quoteParam = getAbiItem({ abi: exchangeActionAbi, name: "quote" }).outputs[0];
export type Quote = AbiParameterToPrimitiveType<typeof quoteParam>;

// ---- AST-derived struct types ----
export type Schedule = AbiParameterToPrimitiveType<typeof scheduleParam>;
export type SaleConfig = AbiParameterToPrimitiveType<typeof saleConfigParam>;
export type BidConfig = AbiParameterToPrimitiveType<typeof bidConfigParam>;
export type ExchangeConfig = SaleConfig | BidConfig;
export type CoveredConfig = AbiParameterToPrimitiveType<typeof coveredConfigParam>;
export type ReservedConfig = AbiParameterToPrimitiveType<typeof reservedConfigParam>;

export const encodeSaleConfig = (c: Omit<SaleConfig, "side">): Hex =>
  encodeAbiParameters([saleConfigParam], [{ ...c, side: Side.Sale }]);
export const decodeSaleConfig = (b: Hex): SaleConfig => decodeAbiParameters([saleConfigParam], b)[0];
export const encodeBidConfig = (c: Omit<BidConfig, "side">): Hex =>
  encodeAbiParameters([bidConfigParam], [{ ...c, side: Side.Bid }]);
export const decodeBidConfig = (b: Hex): BidConfig => decodeAbiParameters([bidConfigParam], b)[0];
/** The side of an ExchangeAction config: its first word. */
export const exchangeSide = (b: Hex): Side => Number(decodeAbiParameters([{ type: "uint8" }], b)[0]) as Side;
/** Decode an ExchangeAction config of either side. */
export const decodeExchangeConfig = (b: Hex): ExchangeConfig =>
  exchangeSide(b) === Side.Sale ? decodeSaleConfig(b) : decodeBidConfig(b);
export const isSaleConfig = (c: ExchangeConfig): c is SaleConfig => c.side === Side.Sale;
export const encodeCoveredConfig = (c: CoveredConfig): Hex => encodeAbiParameters([coveredConfigParam], [c]);
export const decodeCoveredConfig = (b: Hex): CoveredConfig => decodeAbiParameters([coveredConfigParam], b)[0];
export const encodeReservedConfig = (c: ReservedConfig): Hex => encodeAbiParameters([reservedConfigParam], [c]);
export const decodeReservedConfig = (b: Hex): ReservedConfig => decodeAbiParameters([reservedConfigParam], b)[0];
// ---- execution inputs (opaque bytes to Order.execute) ----
/** ExchangeAction sale: (recipient, maxPrice, minActionTimeLeft). */
export const saleInput = (recipient: Address, maxPrice: bigint, minActionTimeLeft = 0n): Hex =>
  encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint64" }], [recipient, maxPrice, minActionTimeLeft]);
/** ExchangeAction bid: (tokenId, minProceeds, proceedsTo). */
export const bidInput = (tokenId: bigint, minProceeds: bigint, proceedsTo: Address): Hex =>
  encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "address" }], [tokenId, minProceeds, proceedsTo]);
/** CoveredNFTPurchase: (recipient). */
export const coveredInput = (recipient: Address): Hex => encodeAbiParameters([{ type: "address" }], [recipient]);
/** Artwork reserved operation: one change of `kind` among the `allowed` bitmask (Artwork.operation). */
export const artworkOperation = (tokenId: bigint, kind: number, allowed: bigint): Hex =>
  encodeAbiParameters([{ type: "uint256" }, { type: "uint8" }, { type: "uint256" }], [tokenId, kind, allowed]);
/** Artwork reservation target: (choice). */
export const artworkChoiceInput = (choice: number): Hex => encodeAbiParameters([{ type: "uint8" }], [choice]);

export const configHash = (config: Hex) => keccak256(config);

export type Kind = "sale" | "bid";
