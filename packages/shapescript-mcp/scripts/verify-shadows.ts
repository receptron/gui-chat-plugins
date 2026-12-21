// After yarn build, check the same WebGL stage the ChatGPT view uses.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { puppeteerAnimationHost } from "./animationHost";
import { decodePng } from "../src/png";

const render = puppeteerAnimationHost({
  page: () =>
    readFile(new URL("../dist/animation.html", import.meta.url), "utf8"),
});
for (const lamp of [
  "orientation 0",
  "position 0 0 6",
  "position 0 0 6\n orientation 0",
]) {
  const script = `camera {
 position 3 0 5
 target 0 0 0
 fov 0.15
}
light {
 ${lamp}
 shadow true
}
light { color 0.03 }
sphere {
 size 0.6
 detail 48
 color white
}
animate {
 key 0 position 0 -1 2
 key 1 position 0 0 2
 key 2 position 0 1 2
 sphere { size 1 }
}`;
  const result = await render({
    kind: "frames",
    script,
    width: 192,
    height: 192,
    times: [0, 1, 1.99],
  });
  assert.equal(result.kind, "frames");
  const { width, height, data } = await decodePng(result.png, {
    maxSide: 1024,
    maxPixels: 1024 * 1024,
  });
  const samples = [0, 1, 2].map((i) =>
    Number(data[4 * ((height - 96) * width + 96 + 192 * i)]),
  );
  console.log(lamp, samples);
  assert.ok(
    Number(samples[0]) > 140 &&
      Number(samples[1]) < 80 &&
      Number(samples[2]) > 140,
  );
}
