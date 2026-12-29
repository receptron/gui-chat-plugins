import { test } from "node:test";
import assert from "node:assert/strict";
import { bakeFracture, fractureCells } from "./fracture.mjs";

test("clipped Voronoi cells tile the plate and share collision and visual rims", () => {
  let state = 19;
  const cells = fractureCells(
    6,
    3,
    0.2,
    32,
    () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296,
  );
  assert.equal(cells.length, 32);
  assert.ok(Math.abs(cells.reduce((sum, c) => sum + c.area, 0) - 18) < 1e-8);
  for (const { x, y, area, profile, shape } of cells) {
    assert.ok(area > 0 && profile.length >= 3);
    assert.equal(shape.vertices.length, profile.length * 2);
    assert.equal(shape.faces.length, profile.length + 2);
    for (const [i, [u, v]] of profile.entries()) {
      assert.ok(x + u >= -3 && x + u <= 3 && y + v >= 0 && y + v <= 3);
      assert.deepEqual(shape.vertices[i].toArray(), [u, v, -0.1]);
      assert.deepEqual(shape.vertices[i + profile.length].toArray(), [
        u,
        v,
        0.1,
      ]);
    }
  }
});
test("fracture seed and exact mirrored playback", () => {
  const settings = { seed: 32, count: 6, fps: 12, seconds: 1 };
  const a = bakeFracture(settings);
  assert.equal(a, bakeFracture(settings));
  assert.notEqual(a, bakeFracture({ ...settings, seed: 31 }));
  const blocks = a.split("animate {").slice(1);
  assert.equal(blocks.length, 6);
  for (const block of blocks) {
    const keys = [...block.matchAll(/ key (\S+) (.+)/g)];
    assert.ok(keys.length > 2);
    assert.equal(keys[0][1], "0");
    assert.equal(keys.at(-1)[1], "2");
    for (const [j, key] of keys.entries()) {
      assert.equal(key[2], keys.at(-1 - j)[2]);
      assert.ok(
        Math.abs(Number(key[1]) + Number(keys.at(-1 - j)[1]) - 2) < 1e-6,
      );
    }
  }
});
test("fracture bounds protect solver before simulation", () => {
  for (const invalid of [
    { count: 65 },
    { count: 1 },
    { seconds: 12, fps: 60 },
    { size: [3, 1, 0.0001] },
    { size: [Infinity, 2, 0.1] },
    { seed: -2 },
    { mode: "slow" },
    { speed: 1 },
  ]) {
    assert.throws(() => bakeFracture(invalid), /fracture/);
  }
});
