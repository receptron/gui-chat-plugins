// Run with node --import tsx scripts/verify-optics.ts after building the view.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { puppeteerAnimationHost } from "./animationHost";
import { decodePng } from "../src/png";

const render = puppeteerAnimationHost({
  page: () =>
    readFile(new URL("../dist/animation.html", import.meta.url), "utf8"),
});
async function pixels(script: string) {
  const result = await render({
    kind: "frames",
    script,
    width: 320,
    height: 200,
    times: [0],
  });
  assert.equal(result.kind, "frames");
  const { width, height, data } = await decodePng(result.png, {
    maxSide: 1024,
    maxPixels: 1024 ** 2,
  });
  // Skip the time label above the image.
  return (x: number, y: number) =>
    data[4 * ((y + height - 200) * width + x)] ?? NaN;
}
const sea = await pixels(`background 0
camera {
 position 0 1 6
 target 0 0 0
 fov .18
}
water {
 size 22 22
 amplitude 0
 color 0 0 0
}
water {
 position 0 -1 0
 size 22 22
}
sphere {
 position 0 1 0
 size .6
 glow 5 0 0
}`);
assert.ok(
  sea(160, 45) > 200 && sea(160, 155) > 100 && sea(80, 155) < 10,
  "the red sphere should appear above and below the waterline",
);
const focus = await pixels(`background 0
camera {
 position 0 0 5
 target 0 0 0
 fov .18
}
postprocess {
 focus 5
 aperture 22
}
cube {
 position 0 0 -.05
 size .8 .8 .1
 glow 5 0 0
}`);
assert.ok(focus(160, 100) > 200);
for (let x = 190; x < 212; x++)
  assert.ok(
    focus(x, 100) < 5,
    "bright silhouette leaked into the background at " + x,
  );

// A defocused highlight must have a single peak, including on the diagonal.
const point = await pixels(`background 0
camera {
 position 0 0 5
 target 0 0 0
 fov .18
}
postprocess {
 focus 2
 aperture 22
}
cube {
 size .04 .04 .01
 glow 10 0 0
}`);
assert.ok(point(160, 100) > 25 && point(165, 100) > 10);
for (const dx of [-1, 0, 1])
  for (const dy of [-1, 0, 1]) {
    if (!dx && !dy) continue;
    let last = 255;
    for (let i = 0; i <= 20; i++) {
      const value = point(160 + dx * i, 100 + dy * i);
      assert.ok(
        value <= last + 2,
        `secondary peak at ${dx * i},${dy * i}: ${last} -> ${value}`,
      );
      last = value;
    }
  }
