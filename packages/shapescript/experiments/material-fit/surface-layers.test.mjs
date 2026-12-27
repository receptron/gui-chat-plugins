import { test } from "node:test";
import assert from "node:assert/strict";
import { compositeSurface } from "./surface-layers.mjs";
test("coverage blends pigment but adds relief, with independent wet and shell finishes", () => {
  const base = [1, 0, 0, 1],
    layer = [2, 1, 0, 0];
  const read = (a, wet = true, photo) =>
    compositeSurface(base, layer, [a], wet, photo);
  assert.deepEqual([...read(0).samples], base);
  assert.deepEqual([...read(0.5).samples], [2, 0.5, 0, 0.5]);
  assert.deepEqual([...read(1).samples], [3, 1, 0, 0]);
  assert.deepEqual(read(1), read(1, false, [0, 255, 0, 255]));
  assert.deepEqual([...read(0, true, [0, 255, 0, 255]).samples], [1, 0, 1, 0]);
  assert.deepEqual(read(0), read(0, true, [0, 255, 0, 0]));
  assert.ok(read(0).finish[1] < read(1).finish[1]);
  assert.ok(read(0).finish[3] > read(1).finish[3]);
  assert.ok(read(0).finish[0] > read(0, false).finish[0]);
});
