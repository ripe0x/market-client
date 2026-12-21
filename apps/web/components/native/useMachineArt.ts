import { useEffect, useState } from "react";
import { encodePacked, keccak256, type Hex } from "viem";
import type { Machine } from "@/lib/machineDemo";

const base = "/api/machine-assets/";
const size = 1536;
async function bitmap(file: string) {
  const img = new Image();
  img.src = base + file;
  await img.decode();
  if (file.endsWith(".jpg")) return createImageBitmap(img, { colorSpaceConversion: "none" });
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  canvas.getContext("2d")!.drawImage(img, 0, 0, size, size);
  return createImageBitmap(canvas, { colorSpaceConversion: "none" });
}

// Use TBAM's own worker with the V1 palette and frame seeds. Never display a stale render for a new hash.
export function useMachineArt({ tokenId, mintHash }: Machine, calibration: Hex, hashes: Hex[]) {
  const key = hashes.join(",");
  const [art, setArt] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!key) return;
    const queue = key.split(",") as Hex[];
    let done = false;
    let active: Worker | undefined;
    const urls: string[] = [];
    const fail = () => {
      if (!done) setFailed(true);
    };
    setFailed(false);
    setArt({});
    const id = BigInt(tokenId);
    const paletteSeed = keccak256(encodePacked(["bytes32", "uint256"], [mintHash, id]));
    const seed = (hash: Hex) =>
      keccak256(encodePacked(["bytes32", "uint256", "bytes32"], [mintHash, id, hash]));
    function display(hash: Hex, png: Blob) {
      if (done) return;
      const url = URL.createObjectURL(png);
      urls.push(url);
      setArt((old) => ({ ...old, [hash]: url }));
    }
    async function render() {
      const cached = await Promise.all(
        queue.map(async (hash) => {
          const response = await fetch(base + calibration + "-" + seed(hash) + ".png").catch(() => null);
          if (response?.status !== 200 || response.headers.get("Content-Type") !== "image/png") return false;
          try {
            const png = await response.blob();
            const image = await createImageBitmap(png);
            const valid = image.width === size && image.height === size;
            image.close();
            if (valid) display(hash, png);
            return valid;
          } catch {
            return false;
          }
        }),
      );
      for (let i = cached.length - 1; i >= 0; i--) if (cached[i]) queue.splice(i, 1);
      if (done || !queue.length) return;
      const worker = new Worker(base + "sketch-worker.js");
      active = worker;
      function next() {
        if (!queue.length || done) return;
        worker.postMessage({
          type: "RENDER",
          paletteSeed,
          renderSeed: seed(queue[0]!),
          calibrationSeed: calibration,
          isLocked: true,
        });
      }
      worker.onerror = fail;
      worker.onmessage = async ({ data }) => {
        if (done) return;
        if (data.type === "INIT_COMPLETE") return next();
        if (data.type === "ERROR") return fail();
        if (data.type !== "FRAME_RENDERED") return;
        const hash = queue.shift();
        const frame: ImageBitmap = data.bitmap;
        if (!hash || !frame || data.renderSeed !== seed(hash)) {
          frame?.close();
          return fail();
        }
        try {
          const canvas = new OffscreenCanvas(frame.width, frame.height);
          canvas.getContext("2d")!.drawImage(frame, 0, 0);
          frame.close();
          const png = await canvas.convertToBlob();
          if (done) return;
          display(hash, png);
          next();
        } catch {
          fail();
        }
      };
      Promise.all(
        [
          "monroe-portrait.jpg",
          "1-face.svg",
          "2-collar.svg",
          "3-eye-shadow.svg",
          "4-hair.svg",
          "5-lips.svg",
          "6-beauty-mark.svg",
        ].map(bitmap),
      )
        .then(([image, ...layers]) => {
          if (done) {
            image!.close();
            layers.forEach((l) => l.close());
            return;
          }
          const canvas = new OffscreenCanvas(size, size);
          worker.postMessage(
            {
              type: "INIT",
              canvas,
              preloadedAssets: { image, layers },
              isSafari: false,
              forceSoftwareBlend: false,
            },
            [canvas, image!, ...layers],
          );
        })
        .catch(fail);
    }
    render().catch(fail);
    return () => {
      done = true;
      active?.terminate();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [key, tokenId, mintHash, calibration]);
  return { art, failed };
}
