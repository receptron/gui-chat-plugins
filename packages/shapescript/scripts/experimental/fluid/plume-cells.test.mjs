import { test } from "node:test";
import assert from "node:assert/strict";
import { cells, cellsWithStats } from "./plume-cells.mjs";

function fixture(count) {
  const data = Buffer.alloc(16 + count * 32 ** 3);
  data.write("PLM1");
  [32, 30, count].forEach((x, i) => data.writeUInt32LE(x, 4 + i * 4));
  return data;
}
test("retains the last sample and fixed connectivity as cells appear", () => {
  const data = fixture(5);
  data[data.length - 1] = 255;
  const mesh = cells(data);
  assert.deepEqual(mesh, cells(data));
  assert.deepEqual(
    mesh.frames.map((f) => f.time),
    [0, 0.1, 4 / 30],
  );
  assert.equal(mesh.indices.length, 24);
  assert.equal(mesh.frames[0].positions[0], mesh.frames[0].positions[3]);
  assert.ok(mesh.frames[2].positions[0] > mesh.frames[2].positions[3]);
  assert.ok(mesh.frames[2].positions.every((x) => x > 2));
});
test("keeps dense input within vertex sample and decoded size budgets", () => {
  const mesh = cells(fixture(30).fill(128, 16), 1);
  assert.ok(
    (mesh.frames.length * mesh.frames[0].positions.length) / 3 <= 480000,
  );
  assert.ok(JSON.stringify(mesh).length <= 20 * 1024 ** 2);
});
test("rejects bad frames, empty plume and invalid stride", () => {
  const data = fixture(3);
  assert.throws(() => cells(data), /no density/);
  assert.throws(() => cells(data.subarray(1)), /header/);
  assert.throws(() => cells(data.subarray(0, 50)), /dimensions/);
  assert.throws(() => cells(data, 0), /stride/);
  assert.throws(() => cells(fixture(1)), /dimensions/);
});
test("interpolates linear RGB by density and scales radii around fixed centers", () => {
  const data = fixture(4);
  for (const [t, value] of [0, 170, 340, 680].entries()) {
    const start = 16 + t * 32 ** 3;
    for (const i of [0, 1, 32, 33, 1024, 1025, 1056, 1057].slice(0, value / 85))
      data[start + i] = 85;
  }
  const palette = [
    [0, 0, 1],
    [0, 1, 0],
    [1, 0, 0],
  ];
  const { mesh, active, retained } = cellsWithStats(data, 1, {
    palette,
    size: 2,
  });
  const legacy = cells(data, 1);
  assert.deepEqual(legacy, cells(data, 1, { size: 1 }));
  assert.equal(active, 1);
  assert.equal(retained, 1);
  assert.deepEqual(mesh.indices, legacy.indices);
  assert.deepEqual(
    mesh.frames.map((f) => f.colors.slice(0, 3)),
    [
      [0, 0, 1],
      [0, 0.5, 0.5],
      [0, 1, 0],
      [1, 0, 0],
    ],
  );
  const diameter = (f) => f.positions[0] - f.positions[3];
  assert.ok(
    Math.abs(diameter(mesh.frames[1]) - 2 * diameter(legacy.frames[1])) < 0.002,
  );
});
test("rejects malformed density colors and out of range sizes", () => {
  const data = fixture(2);
  for (const size of [NaN, 0, 0.09, 3.1, Infinity, "1"])
    assert.throws(() => cells(data, 1, { size }), /size/);
  for (const palette of [
    null,
    [],
    [[1, 1, 1]],
    Array(9).fill([1, 1, 1]),
    [
      [0, 0, 0],
      [1, -1, 0],
    ],
    [
      [1, 1],
      [0, 0, 0],
    ],
    [
      [0, 1, NaN],
      [1, 1, 1],
    ],
    Array(2),
  ])
    assert.throws(() => cells(data, 1, { palette }), /palette/);
});
