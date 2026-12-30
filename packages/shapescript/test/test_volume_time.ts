import assert from "node:assert/strict";
import { it } from "node:test";
import * as T from "three";
import { volumeClock, sameVolumeWindows } from "../src/display/volumeTime";
import { visibleVolumes } from "../src/display/volumeTiles";
import { createVolumeCache } from "../src/display/volumeCache";
import { volumeSpec } from "../src/shapescript/volume";

const a = {
  ...volumeSpec("clouds", [], () => []),
  quality: "low" as const,
  duration: 2,
  window: { start: 4, end: 7 },
  glsl: "float densityAt(vec3 p, vec3 uvw, vec3 size, vec4 params, float time, float seed) { return time; }",
};
const b = { ...a, window: { start: 5, end: 8 } };
it("starts a fresh local clock and rejects history at either edge of a volume window", () => {
  const camera = new T.PerspectiveCamera(90, 1, 0.1, 1000);
  camera.position.fromArray(a.position);
  camera.updateMatrixWorld();
  const clip = camera.projectionMatrix
    .clone()
    .multiply(camera.matrixWorldInverse);
  const counts = [3.9, 4, 5, 7, 8, 4].map(
    (t) => visibleVolumes([a, b], camera, clip, t).length,
  );
  assert.deepEqual(counts, [0, 1, 2, 1, 0, 1]);
  assert.deepEqual(
    [3, 4, 5, 6.5, 7].map((t) => volumeClock(a, t)),
    [-1, 0, 1, 2, -1],
  );
  assert.equal(sameVolumeWindows([a, b], 4.95, 5), false);
  assert.equal(sameVolumeWindows([a, b], 6.95, 7), false);
  assert.equal(sameVolumeWindows([a, b], 6.1, 6.2), true);
});

it("keeps overlapping timed instances of one animated density in separate grids", () => {
  const clocks: number[] = [];
  const cache = createVolumeCache(
    { capabilities: { maxTextureSize: 8192 } } as unknown as T.WebGLRenderer,
    (shader, _, slice) => {
      if (!slice && shader.uniforms.clock0)
        clocks.push(shader.uniforms.clock0.value);
    },
  );
  cache.begin([a, b], 5.5);
  assert.notEqual(cache.get(a).field, cache.get(b).field);
  assert.deepEqual(clocks, [1.5, 0.5]);
  cache.begin([a, b], 5);
  cache.get(a);
  cache.get(b);
  assert.deepEqual(clocks, [1.5, 0.5, 1, 0]);
  cache.dispose();
});
