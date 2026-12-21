// Run after yarn build. A bright, stationary point must illuminate pixels
// beyond its own diameter only when bloom is active and above threshold.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { puppeteerAnimationHost } from "./animationHost";
import { decodePng } from "../src/png";
const render = puppeteerAnimationHost({
  page: () =>
    readFile(new URL("../dist/animation.html", import.meta.url), "utf8"),
});
async function sample(bloom: number, threshold: number, exposure: number) {
  const script = `background 0 0 0
camera {
 position 0 0 5
 target 0 0 0
 fov 0.2
}
postprocess {
 tone reinhard
 bloom ${bloom}
 threshold ${threshold}
 exposure ${exposure}
 radius 0.6
}
particles glow {
 count 1
 speed 0
 scale 0.4
 brightness 6
 color 1 0.2 0.05
}`;
  const frames = await render({
    kind: "frames",
    script,
    width: 192,
    height: 192,
    times: [0, 1],
  });
  assert.equal(frames.kind, "frames");
  const { data, width, height } = await decodePng(frames.png, {
    maxSide: 1024,
    maxPixels: 1024 * 1024,
  });
  const red = (x: number) => Number(data[4 * ((height - 96) * width + x)]);
  assert.equal(red(96), red(288));
  return { core: red(96), halo: red(114) };
}
const plain = await sample(0, 0, 1);
const bright = await sample(1, 0.25, 1);
const blocked = await sample(1, 10, 1);
const dim = await sample(0, 0, 0.1);
console.log({ plain, bright, blocked, dim });
assert(plain.core > 200 && plain.core < 255);
assert(dim.core < plain.core);
assert(plain.halo === 0 && blocked.halo === 0 && bright.halo > 5);
