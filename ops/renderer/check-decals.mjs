// Run after upgrading both the renderer and Worker. Never publishes a work.
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { encodePng } from "../../packages/shapescript-mcp/src/render.ts";
const endpoint = "https://share.mulmocast.com/mcp/shapescript";
const side = 1254;
const pixels = new Uint8Array(side * side * 4);
for (let y = 180; y < 490; y++)
  for (let x = 160; x < 1094; x++)
    if (x < 340 || x > 914 || (y > 280 && y < 390))
      pixels.set([234, 20, 40, 255], (y * side + x) * 4);
const textures = [
  {
    name: "texture.png",
    data: Buffer.from(await encodePng(pixels, side, side, 4)).toString(
      "base64",
    ),
  },
];
async function call(name, args) {
  const r = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  assert.ok(r.ok, String(r.status));
  const { result, error } = await r.json();
  if (error) throw Error(error.message);
  const message = result.content.find((c) => c.type === "text")?.text;
  if (
    result.isError ||
    result.structuredContent?.animationReview?.status === "failed"
  )
    throw Error(message?.slice(-500));
  return result;
}
const stamp = (direction) => `decal {
 texture "texture.png"
 position ${direction}
 size 0.61 0.228
 crop 0 0.09 1 0.37
}`;
const sphere = `sphere {
 ${stamp("0 0.14 1")}
}`;
const imported = `export define PrintedBall {
 import "snakajima/golf-ball@1.0" as GolfBall
 option shellColor #F6F7F4
 option shellRoughness 0.22
 option depthRatio 0.009
 GolfBall {
  shellColor shellColor
  shellRoughness shellRoughness
  depthRatio depthRatio
  ${["0 0.14 1", "0 0 -1", "1 0 0", "-1 0 0", "0 1 0"].map(stamp).join("\n")}
 }
}
animate {
 key 0 orientation 0 0 0
 key 1 orientation 0 0.5 0
 PrintedBall
}`;
for (const [label, script, times] of [
  ["sphere", sphere, [0]],
  ["ball", imported, [0, 0.5, 1]],
]) {
  if (label === "ball" && !process.argv.includes("--golf")) continue;
  const result = await call("render_frames", {
    script,
    times,
    width: 320,
    height: 320,
    textures,
  });
  const image = result.content.find((c) => c.type === "image");
  assert.ok(image?.data);
  writeFileSync(
    join(tmpdir(), "decal-" + label + ".png"),
    Buffer.from(image.data, "base64"),
  );
  console.log(label, "render_frames OK", image.mimeType);
}
const review = await call("check_shapescript", {
  script: process.argv.includes("--golf")
    ? imported
    : `animate {\n key 0 orientation 0 0 0\n key 1 orientation 0 0.5 0\n ${sphere}\n}`,
  textures,
  animationReview: { width: 320, height: 320 },
});
assert.ok(review.structuredContent?.animationReview);
console.log(
  "animationReview",
  JSON.stringify(review.structuredContent.animationReview).slice(0, 220),
);
