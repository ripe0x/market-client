// Optional warm-up. Save the browser's actual TBAM renders beside the local fixture.
import { chromium } from "@playwright/test";
import { encodePacked, keccak256 } from "viem";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const file = process.env.MACHINE_MANIFEST;
const { fork } = JSON.parse(readFileSync(file, "utf8"));
const dir = join(dirname(file), "frames");
mkdirSync(dir, { recursive: true, mode: 0o700 });
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const { tokenId, mintHash } of fork.machines) {
    await page.goto("http://127.0.0.1:3147/machines?id=" + tokenId);
    const image = page.locator("figure > img");
    await image.waitFor({ timeout: 120000 });
    const buttons = page.locator("figure button");
    const count = await buttons.count();
    for (let i = 0; i < Math.max(count, 1); i++) {
      if (count) await buttons.nth(i).click({ timeout: 120000 });
      const hash = await page.locator("figure code").innerText();
      const seed = keccak256(
        encodePacked(["bytes32", "uint256", "bytes32"], [mintHash, BigInt(tokenId), hash]),
      );
      const output = join(dir, fork.calibration + "-" + seed + ".png");
      if (existsSync(output)) continue;
      const src = await image.evaluate(async (el) => {
        await el.decode();
        if (el.naturalWidth !== 1536 || el.naturalHeight !== 1536) throw Error("Unexpected image size");
        const canvas = document.createElement("canvas");
        canvas.width = el.naturalWidth;
        canvas.height = el.naturalHeight;
        canvas.getContext("2d").drawImage(el, 0, 0);
        return canvas.toDataURL("image/png");
      });
      assert.match(src, /^data:image\/png;base64,/);
      writeFileSync(output, Buffer.from(src.split(",")[1], "base64"), { flag: "wx", mode: 0o600 });
      console.log("Saved", tokenId, hash);
    }
  }
} finally {
  await browser.close();
}
