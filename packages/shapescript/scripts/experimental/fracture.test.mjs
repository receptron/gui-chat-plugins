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

const triangle = [
  [0, 0],
  [1, 0],
  [0.5, 1],
];
const pentagon = [
  [0, 0.64],
  [0.5, 0],
  [1, 0.64],
  [0.78, 1],
  [0.22, 1],
];
test("custom cells conserve plate area, winding and center of mass", () => {
  for (const [outline, area] of [
    [triangle, 0.5],
    [pentagon, 0.5 * 0.64 + (0.36 * (1 + 0.56)) / 2],
  ]) {
    for (const ring of [outline, outline.slice().reverse()]) {
      let state = 576;
      const cells = fractureCells(
        8,
        3,
        0.12,
        64,
        () =>
          (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296,
        ring,
      );
      assert.equal(cells.length, 64);
      assert.ok(
        Math.abs(cells.reduce((s, c) => s + c.area, 0) - 24 * area) < 1e-9,
      );
      assert.ok(Math.abs(cells.reduce((s, c) => s + c.area * c.x, 0)) < 1e-9);
      if (outline === triangle)
        assert.ok(
          Math.abs(cells.reduce((s, c) => s + c.area * c.y, 0) - 24 * area) <
            1e-9,
        );
      for (const { x, y, profile } of cells) {
        for (const [dx, dy] of profile) {
          const px = (x + dx) / 8 + 0.5,
            py = (y + dy) / 3;
          for (const [i, [a, b]] of outline.entries()) {
            const [c, d] = outline[(i + 1) % outline.length];
            assert.ok((c - a) * (py - b) - (d - b) * (px - a) >= -1e-10);
          }
        }
      }
    }
  }
});
test("custom outline rejects malformed, tiny and self-crossing boundaries", () => {
  const star = [0, 2, 4, 1, 3].map((i) => pentagon[i]);
  for (const outline of [
    null,
    [],
    triangle.slice(1),
    Array(33).fill([0, 0]),
    [...triangle, triangle[0]],
    [
      [0, 0],
      [1, 0],
      [0, 0.01],
    ],
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0.5, 0],
      [0, 1],
    ],
    star,
    [
      [0, 0],
      [0.5, 0],
      [1, 0],
      [0, 1],
    ],
    [
      [0, 0],
      [1, 0],
      [-0.5, 1],
    ],
    [
      [0, 0],
      [1, 0],
      [NaN, 1],
    ],
    [
      [0, 0],
      [1, 0],
      [0, 1, 1],
    ],
  ]) {
    assert.throws(() => bakeFracture({ outline }), /fracture outline/);
  }
  for (const origin of [
    null,
    [1, 1],
    [0.2],
    [-1, 0],
    [0.5, Infinity],
    ["0", 0],
  ]) {
    assert.throws(
      () => bakeFracture({ outline: triangle, origin }),
      /fracture origin/,
    );
  }
});
test("blast origin changes trajectories and preserves starting poses and shapes", () => {
  const config = {
    outline: pentagon,
    seed: 11,
    count: 8,
    fps: 10,
    seconds: 1,
    mode: "forward",
  };
  const left = bakeFracture({ ...config, origin: pentagon[0] });
  const right = bakeFracture({ ...config, origin: pentagon[2] });
  assert.notEqual(left, right);
  const initial = (script) =>
    script
      .split("\n")
      .filter((s) => !s.startsWith(" key ") || s.startsWith(" key 0 "));
  assert.deepEqual(initial(left), initial(right));
  assert.equal(
    bakeFracture(config),
    bakeFracture({ ...config, outline: pentagon.slice().reverse() }),
  );
  assert.equal(
    bakeFracture({ count: 4 }),
    bakeFracture({ count: 4, origin: [0.5, 0.5] }),
  );
});

// The vertex mean lies in the gap between the arms.
const fork = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0.75, 1],
  [0.75, 0.25],
  [0.25, 0.25],
  [0.25, 1],
  [0, 1],
];

test("concave plates conserve area and first moments without bridging a notch", () => {
  for (const count of [3, 24, 64]) {
    let state = 576;
    const cells = fractureCells(
      8,
      4,
      0.2,
      count,
      () =>
        (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296,
      fork,
    );
    assert.equal(cells.length, count);
    assert.ok(Math.abs(cells.reduce((s, c) => s + c.area, 0) - 20) < 1e-9);
    assert.ok(Math.abs(cells.reduce((s, c) => s + c.area * c.x, 0)) < 1e-9);
    assert.ok(
      Math.abs(cells.reduce((s, c) => s + c.area * c.y, 0) - 34) < 1e-9,
    );
    for (const { x, y, profile, shape } of cells) {
      for (const [i, [a, b]] of profile.entries()) {
        assert.deepEqual(shape.vertices[i].toArray(), [a, b, -0.1]);
        const [c, d] = profile[(i + 1) % profile.length];
        for (const [u, v] of profile)
          assert.ok((c - a) * (v - b) - (d - b) * (u - a) >= -1e-10);
        for (let j = 0; j <= 32; j++) {
          const px = x + a + ((c - a) * j) / 32,
            py = y + b + ((d - b) * j) / 32;
          assert.ok(Math.abs(px) <= 4 && py >= 0 && py <= 4);
          assert.ok(Math.abs(px) >= 2 || py <= 1);
        }
      }
    }
  }
});

test("concave winding, origin and body limits", () => {
  const settings = { outline: fork, count: 7, seconds: 1, fps: 6 };
  const script = bakeFracture(settings);
  assert.equal(
    script,
    bakeFracture({ ...settings, outline: fork.slice().reverse() }),
  );
  assert.equal(script.match(/animate \{/g).length, 7);
  assert.doesNotMatch(script, /NaN|Infinity/);
  assert.throws(() => bakeFracture({ ...settings, count: 2 }), /count/);
  assert.throws(
    () => bakeFracture({ ...settings, origin: [0.5, 0.5] }),
    /fracture origin/,
  );
  assert.doesNotThrow(() => bakeFracture({ ...settings, origin: [0.25, 0.8] }));
});
