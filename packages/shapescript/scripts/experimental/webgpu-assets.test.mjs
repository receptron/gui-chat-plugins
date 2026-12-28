import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { conversionOptions, halfSize } from "./webgpu-assets.mjs";
import { loadTerrainZip } from "../../src/shapescript/terrainZip.ts";

const asset = (name) =>
  readFileSync(new URL("./fixtures/" + name, import.meta.url));
test("WebGPU shares CLI texture names and decodes each PNG independently", async () => {
  const png = (name) =>
    "data:image/png;base64," + asset(name).toString("base64");
  const { textures } = await conversionOptions({
    texture: { "a.png": png("tiles.png"), "b.png": png("bands.png") },
  });
  assert.equal(textures["a.png"].width, 128);
  assert.notDeepEqual(textures["a.png"].data, textures["b.png"].data);
  const single = await conversionOptions({ texture: png("tiles.png") });
  assert.deepEqual(single.textures["texture.png"], textures["a.png"]);
  await assert.rejects(
    conversionOptions({ texture: "https://invalid" }),
    /PNG/,
  );
  await assert.rejects(
    conversionOptions({ texture: "data:image/png;base64,AAAA" }),
  );
});
test("Survey crosses a bundle boundary as data and preserves elevation", async () => {
  const terrain = loadTerrainZip(asset("survey.zip"));
  const { models } = await conversionOptions({ terrain });
  const other = models.get("terrain.zip");
  assert.notEqual(other, terrain);
  assert.equal(other.heights, terrain.heights);
  assert.equal(other.surface(0, 0), terrain.surface(0, 0));
});
test("2x colour resolve averages distinct adjacent tiles in place", () => {
  const data = new Uint8Array([
    1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 16, 17, 18, 9, 10, 11, 12, 13,
    14, 15, 16, 19, 20, 21, 22, 23, 24, 25, 26,
  ]);
  assert.deepEqual([...halfSize(data, 4, 2)], [7, 8, 9, 10, 17, 18, 19, 20]);
});
