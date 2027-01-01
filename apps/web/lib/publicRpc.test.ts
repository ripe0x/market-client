import { afterEach, expect, it, vi } from "vitest";
import { backupRpcs, mainnetRpc, sepoliaRpc } from "./env";
import { publicRpc } from "./publicRpc";

afterEach(() => vi.unstubAllGlobals());

it("only enables the public fallbacks for their own chain and approved primary", () => {
  expect(backupRpcs(1, mainnetRpc)).toEqual(["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"]);
  expect(backupRpcs(11155111, sepoliaRpc)).toEqual(["https://ethereum-sepolia-rpc.publicnode.com"]);
  expect(backupRpcs(1, "http://127.0.0.1:8545")).toEqual([]);
  expect(backupRpcs(1, sepoliaRpc)).toEqual([]);
  expect(backupRpcs(11155111, mainnetRpc)).toEqual([]);
});

it("stops at the primary for reverts and never forwards wallet methods to a backup", async () => {
  const hosts: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const { method, id } = JSON.parse(String(init.body));
    hosts.push(url);
    if (method === "eth_call") return Response.json({ jsonrpc: "2.0", id, error: { code: 3, message: "execution reverted" } });
    return new Response(null, { status: 429 });
  });
  const transport = publicRpc(1, mainnetRpc, {})({});
  await expect(transport.request({ method: "eth_call", params: [{}, "latest"] })).rejects.toThrow();
  await expect(transport.request({ method: "eth_requestAccounts" })).rejects.toThrow();
  expect(hosts).toEqual([mainnetRpc, mainnetRpc].map(url => new URL(url).href));
});

it("tries both backups on throttling and surfaces failure when all are unavailable", async () => {
  const hosts: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    hosts.push(url);
    return new Response(null, { status: 429 });
  });
  const transport = publicRpc(1, mainnetRpc, {})({});
  await expect(transport.request({ method: "eth_chainId" })).rejects.toThrow();
  expect(hosts).toEqual([mainnetRpc, ...backupRpcs(1, mainnetRpc)].map(url => new URL(url).href));
});
