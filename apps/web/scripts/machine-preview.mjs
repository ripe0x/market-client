import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawn } from "node:child_process";

const [, , directory, tbam, service] = process.argv;
const manifest = resolve(directory, "machine.json");
const data = readFileSync(manifest, "utf8");
const m = JSON.parse(data);
const rpc = "http://127.0.0.1:18546";
const site = "http://127.0.0.1:3147";
const args = {
  indexer: ["--filter", "@market/indexer", "dev:v1", "--port", "42249"],
  web: ["--filter", "@market/web", "exec", "next", "dev", "-H", "127.0.0.1", "-p", "3147"],
  frames: ["--filter", "@market/web", "exec", "node", "scripts/machine-frames.mjs"],
  test: [
    "--filter",
    "@market/web",
    "exec",
    "playwright",
    "test",
    "e2e/machine.spec.ts",
    "--project=desktop",
    "--output",
    resolve(directory, "results"),
  ],
};
if (!Object.hasOwn(args, service)) throw Error("Choose indexer, web, frames or test");
const env = {
  ...process.env,
  NEXT_PUBLIC_DOCS_ONLY: "0",
  NEXT_PUBLIC_MARKET_V1: "1",
  NEXT_PUBLIC_CHAIN_ID: "31337",
  NEXT_PUBLIC_NATIVE_MARKET_CHAIN_ID: "31337",
  NEXT_PUBLIC_NATIVE_MARKET_ADDRESS: m.market,
  NEXT_PUBLIC_NATIVE_MARKET_RUNTIME_HASH: m.marketHash,
  NEXT_PUBLIC_RPC_URL: rpc,
  RPC_URL: rpc,
  NEXT_PUBLIC_INDEXER_URL: "http://127.0.0.1:42249",
  NEXT_PUBLIC_SITE_URL: site,
  E2E_BASE_URL: site,
  V1_PAYMENTS_ADDRESS: m.payments,
  PONDER_START_BLOCK: String(m.marketBlock),
  PONDER_RPC_URL: rpc,
  DATABASE_SCHEMA: "machinefork",
  PGLITE_DIR: resolve(directory, "pg"),
  NEXT_DIST_DIR: ".next-machine-local",
  NEXT_PUBLIC_LOCAL_DEMO: data,
  MACHINE_MANIFEST: manifest,
  TBAM_PUBLIC_DIR: resolve(tbam, "frontend/public"),
};
delete env.DATABASE_URL;
spawn("pnpm", args[service], { env, stdio: "inherit" }).on("exit", (code) => process.exit(code ?? 1));
