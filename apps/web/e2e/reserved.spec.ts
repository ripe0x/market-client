// Reserved actions via the local Artwork example: issued on /reserved, used on /o/[address]. Issue a reserved
// palette change (approve the Artwork token, then create, which reserves and activates in one call), execute a
// chosen option for the exact price, and assert the on-chain palette changed. Then the same for the
// renderer on the same token (independent scope). No mocks: real Artwork, real orders.
import { test, expect } from "@playwright/test";
import { readOrder, OrderState } from "@market/protocol";
import { injectWallet } from "./wallet";
import { ACC, D, pub, waitFor, connect } from "./helpers";
import { mintArtwork, artColor, artRenderer } from "./actions";

const ART_ID = 100n;

async function issueAndExecute(page: import("@playwright/test").Page, kindLabel: "Palette" | "Renderer", choice: number) {
  await page.goto("/reserved");
  await connect(page);
  await page.getByLabel("Artwork NFT number").fill(ART_ID.toString());
  await page.getByLabel("Change kind").selectOption({ label: kindLabel });
  await page.getByLabel("Price in ETH").fill("0.1");
  await page.getByLabel("Sent to Artwork").fill("0.05");
  await page.getByLabel("Expires in hours").fill("24");

  const issue = page.getByRole("button", { name: "Create reserved action" });
  await expect(issue).toBeEnabled({ timeout: 20_000 }); // steps built from the form
  await issue.click();

  // Approve then create (two prompts, or one atomic batch), then navigate to the new reserved order.
  await page.waitForURL(/\/o\/0x[0-9a-fA-F]{40}/, { timeout: 90_000 });
  const order = new URL(page.url()).pathname.split("/o/")[1] as `0x${string}`;
  await waitFor(() => readOrder(pub, D, order).then((i) => i.state), (s) => s === OrderState.Live);

  await page.getByRole("button", { name: `${kindLabel} ${choice}`, exact: true }).click();
  await page.getByRole("button", { name: /^Change to (palette|renderer) \d+ for [\d.]+ ETH$/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Change to (palette|renderer) \d+ for [\d.]+ ETH$/ }).click();
  await waitFor(() => readOrder(pub, D, order).then((i) => i.state), (s) => s === OrderState.Completed);
  return order;
}

test("reserve and execute a palette change, then a renderer change", async ({ page }) => {
  await mintArtwork(ACC.me, ART_ID);
  await waitFor(() => artColor(ART_ID).catch(() => null), (v) => v !== null);

  await injectWallet(page); // ME owns the Artwork token

  await issueAndExecute(page, "Palette", 2);
  expect(await artColor(ART_ID)).toBe(2);

  await issueAndExecute(page, "Renderer", 1);
  expect(await artRenderer(ART_ID)).toBe(1);

  // Mobile/desktop: no horizontal overflow on the reserved screens.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
