import { test } from "node:test";
import assert from "node:assert/strict";
import { cells } from "./plume-cells.mjs";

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
