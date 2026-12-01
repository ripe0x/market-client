import { test, expect } from "@playwright/test";
import { injectWallet } from "./wallet";
import { ACC, D, collections, mint, mineBlocks, waitFor, connect, ownerOf, positionsOf, warpPast, blockTime, eth, wallet, pub, chain, waitIndexer } from "./helpers";
import { tx, fixedSchedule } from "@market/protocol";

const lower = (a: string) => a.toLowerCase();

test("recover the NFT from a live listing past its deadline", async ({ page }) => {
  const c = await collections();
  const id = await mint(c.driftlines, ACC.me);
  const deadline = (await blockTime()) + 3600n;
  const spec = tx.saleSpec(D, { nft: c.driftlines, tokenId: id, schedule: fixedSchedule(eth("1")), maxRoyaltyBps: 10000, deadline });
  const create = tx.create(D, spec);
  const send = async (call: object) => {
    const hash = await wallet(ACC.me).writeContract({ ...call, account: ACC.me, chain } as never);
    await pub.waitForTransactionReceipt({ hash });
  };
  // The listing pulls the token during create, so approve first; then the simulated address is the
  // one create deploys (approval does not move Market's nonce).
  await send(tx.approveToken(c.driftlines, D.exchange!, id));
  const { result } = await pub.simulateContract({ ...(create as object), account: ACC.me } as never);
  const order = result as `0x${string}`;
  await send(create);
  await warpPast(deadline);
  await mineBlocks();
  await waitIndexer(process.env.E2E_INDEXER_URL);
  await waitFor(() => positionsOf(ACC.me), (p) => p.listings.some((l) => lower(l.address) === lower(order)));

  await injectWallet(page);
  await page.goto("/positions");
  await connect(page);
  const row = page.locator('[role="row"]').filter({ hasText: `#${id}` }).first();
  await row.getByRole("button", { name: /Cancel and withdraw|Recover/ }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: /Cancel and withdraw|Recover/ }).first().click();

  await waitFor(() => ownerOf(c.driftlines, id), (o) => lower(o) === lower(ACC.me));
  expect(lower(await ownerOf(c.driftlines, id))).toBe(lower(ACC.me));
});
