import { Matrix4, PerspectiveCamera } from "three";
import { visibleVolumes } from "../src/display/volumeTiles";
import { plumeFields } from "../src/display/plumeReplay";
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  bindPlume,
  createPlumeTexture,
  readPlume,
} from "../src/display/plumeReplay";
import { traceShader } from "../src/display/volumeShaders";
import { volumeSpec } from "../src/shapescript/volume";
import { parseArgs } from "../src/cli/args";

function bake() {
  const data = Buffer.alloc(16 + 2 * 32 ** 3);
  data.write("PLM1");
  data.writeUInt32LE(32, 4);
  data.writeUInt32LE(30, 8);
  data.writeUInt32LE(2, 12);
  data.fill(250, 16 + 32 ** 3);
  return data;
}

it("validates PLM1 header, dimensions, rate and exact length before allocating a texture", () => {
  const bytes = bake();
  for (const n of [0, 15, bytes.length - 1])
    assert.throws(() => readPlume(bytes.subarray(0, n)), /PLM1/);
  for (const [pos, val] of [
    [0, 0],
    [4, 33],
    [8, 31],
    [12, 301],
    [12, 1],
  ] as const) {
    const corrupt = bake();
    corrupt.writeUInt32LE(val, pos);
    assert.throws(() => readPlume(corrupt), /PLM1/);
  }
});

it("holds endpoints and reuses one R8 texture across arbitrary sub-frame seeks", () => {
  const { texture, seek } = createPlumeTexture(readPlume(bake()));
  const pixels = texture.image.data;
  assert.ok(pixels);
  assert.equal(pixels.length, 32 ** 3);
  for (const [t, d] of [
    [1 / 60, 125],
    [2, 250],
    [-1, 0],
    [1 / 60, 125],
  ] as const) {
    seek(t);
    assert.equal(texture.image.data, pixels);
    assert.equal(pixels[0], d);
    const v = texture.version;
    seek(t);
    assert.equal(texture.version, v);
  }
  texture.dispose();
});

it("replaces only a single unambiguous built-in plume and keeps binary data out of scene JSON", () => {
  const fog = volumeSpec("volume", [], () => []);
  const smoke = { ...fog, type: "smoke" as const };
  const other = { ...smoke };
  const saved = JSON.stringify(smoke);
  for (const list of [
    [fog],
    [smoke, other],
    [{ ...smoke, glsl: "custom" }],
    [{ ...smoke, advection: 1 }],
  ])
    assert.throws(() => bindPlume(list, bake()), /exactly one/);
  bindPlume([fog, smoke], bake());
  assert.equal(JSON.stringify(smoke), saved);
  assert.match(traceShader([fog, smoke]), /textureLod\(plume1,q/);
  assert.doesNotMatch(traceShader([other]), /sampler3D plume/);
});

it("accepts local volume replay for WebGL HTML and WebGPU frames only on supported commands", () => {
  const flags = ["scene.shape", "--volume-cache", "wind.plm"];
  for (const tail of [
    ["-o", "take.html"],
    ["--backend", "webgpu", "-o", "a.png"],
  ]) {
    const opts = parseArgs(["render", ...flags, ...tail]);
    assert.ok(opts !== "help");
    assert.equal(opts.volumeCache, "wind.plm");
  }
  assert.throws(
    () => parseArgs(["audio", ...flags, "-o", "out.wav"]),
    /volume-cache/,
  );
});

it("uses the same density on distant LOD copies", () => {
  const v = {
    ...volumeSpec("volume", [], () => []),
    type: "steam" as const,
    quality: "high" as const,
  };
  bindPlume([v], bake());
  const camera = new PerspectiveCamera(60, 1, 0.1, 2000);
  camera.position.z = 1200;
  camera.updateMatrixWorld();
  const clip = new Matrix4().multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse,
  );
  const distant = visibleVolumes([v], camera, clip)[0]?.spec;
  assert.ok(distant);
  assert.equal(distant.quality, "low");
  assert.equal(plumeFields.get(distant), plumeFields.get(v));
});
