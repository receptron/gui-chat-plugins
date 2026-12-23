// Run after yarn build (at the root), in a real headless Chrome:
//
//   yarn workspace @gui-chat-plugin/shapescript-mcp tsx scripts/verify-overlays.ts [out dir]
//
// A label anchored to a crate that crosses the frame must be drawn over the
// crate at both ends of its travel, a fixed image must be drawn where it was
// put, and render_frames must say which text leaves the frame at which time.
// Needs no file and no network: the lettering is the engine's own, and the
// picture its generated test pattern.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { FRAMES_TOOL, serve, type McpEnv, type ToolResult } from "../src/mcp";
import type { FrameOverlays } from "../src/animation";
import { decodePng } from "../src/png";
import { puppeteerAnimationHost } from "./animationHost";

const WIDTH = 384;
const HEIGHT = 216;
/** The strip above each tile that names its time (`view/animation.ts`). */
const LABEL = 20;

const script = `background 0 0 0
camera {
 position 0 0 10
 target 0 0 0
 fov 0.2
}
animate {
 key 0 position -2 0 0
 key 4 position 2 0 0
 cube {
  name "crate"
  size 0.6
  color 1 0 0
 }
}
// 1: rides above the crate.
overlay {
 text "HOH"
 size 90
 anchor "crate"
 offset 0 300
}
// 2: a fixed picture, bottom right.
overlay {
 image "test-pattern"
 width 220
 x 0.85
 y 0.82
}
// 3: hangs off the left edge until 2 s.
overlay {
 text "OFF"
 color 0 1 0
 size 100
 align right
 x 0.02
 y 0.9
 end 2
}`;

const env: McpEnv = {
  view: async () => "",
  animation: puppeteerAnimationHost({
    page: () =>
      readFile(join(import.meta.dirname, "../dist/animation.html"), "utf8"),
  }),
};
const answered = await serve(
  new Request("http://localhost/mcp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: FRAMES_TOOL,
        arguments: { script, times: [0, 4], width: WIDTH, height: HEIGHT },
      },
    }),
  }),
  env,
);
const result = ((await answered.json()) as { result: ToolResult }).result;
const words = result.content
  .map((part) => ("text" in part ? part.text : ""))
  .join("\n");
console.log(words);
assert.ok(!result.isError, "frames were drawn");
const picture = result.content.find((part) => part.type === "image");
assert.ok(picture && picture.type === "image");
const png = Buffer.from(picture.data, "base64");
const [out] = process.argv.slice(2);
if (out) {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "overlays.png"), png);
}

// What it says of the overlays, at each time.
const frames = result.structuredContent?.frames as {
  overlays?: FrameOverlays;
}[];
const [opening, closing] = frames.map((frame) => frame.overlays);
assert.ok(opening && closing, "each frame's overlays were read");
assert.deepEqual([opening.width, opening.height], [1920, 1080]);
assert.deepEqual(
  opening.outOfFrame.map((one) => [one.overlay, one.text]),
  [[3, "OFF"]],
);
assert.ok((opening.outOfFrame[0]?.past[0] ?? 0) > 20);
assert.deepEqual(closing.outOfFrame, [], "gone at its end");
assert.deepEqual([opening.shown, closing.shown], [3, 2]);
assert.deepEqual(opening.unanchored.concat(closing.unanchored), []);
assert.match(words, /1\) t = 0\.00 s.*OVERLAY WARNING: overlay 3 "OFF"/);

// And what it drew: where the crate and its label are in each tile.
const sheet = await decodePng(png, { maxSide: 2048, maxPixels: 2048 * 2048 });
function centreOf(
  tile: number,
  rows: [number, number],
  is: (r: number, g: number, b: number) => boolean,
) {
  let sum = 0;
  let count = 0;
  for (let y = Math.floor(rows[0] * HEIGHT); y < rows[1] * HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const at = 4 * ((LABEL + y) * sheet.width + tile * WIDTH + x);
      if (
        is(
          Number(sheet.data[at]),
          Number(sheet.data[at + 1]),
          Number(sheet.data[at + 2]),
        )
      ) {
        sum += x;
        count++;
      }
    }
  return { x: count ? sum / count : NaN, count };
}
const red = (r: number, g: number, b: number) => r > 90 && g < 60 && b < 60;
const white = (r: number, g: number, b: number) =>
  r > 200 && g > 200 && b > 200;
const seen = [0, 1].map((tile) => ({
  crate: centreOf(tile, [0.35, 0.65], red),
  label: centreOf(tile, [0, 0.4], white),
  // (Brighter than the tile's own border, and not the green text at the left.)
  image: centreOf(tile, [0.68, 1], (r, _g, b) => r + b > 200),
}));
console.log(seen);
for (const { crate, label, image } of seen) {
  assert.ok(crate.count > 20, "the crate is in the frame");
  assert.ok(label.count > 20, "its label is drawn");
  assert.ok(Math.abs(label.x - crate.x) < 4, "the label is over the crate");
  // 220 by 110 of 1080 high: about 44 by 22 pixels of a 216 tile.
  assert.ok(image.count > 500, "the image is drawn");
  assert.ok(Math.abs(image.x - 0.85 * WIDTH) < 4, "where it was put");
}
const [first, last] = seen;
assert.ok(first && last);
assert.ok(last.crate.x - first.crate.x > 40, "the crate crossed the frame");
assert.ok(last.label.x - first.label.x > 40, "and its label with it");
console.log("ok");
process.exit(0);
