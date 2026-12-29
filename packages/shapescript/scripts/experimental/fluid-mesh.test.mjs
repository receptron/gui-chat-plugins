import { test } from "node:test";
import assert from "node:assert/strict";
import { createRelief } from "./fluid/mesh.mjs";

test("maps solver rows to Y-up relief with outward winding and linear color", () => {
  const { add, take } = createRelief(2, 2);
  const state = new Float32Array(16);
  state[2] = 1;
  state[7] = 1;
  state[14] = 4;
  add(0, state);
  state.fill(0);
  add(1, state);
  const [a, b] = take.frames;
  assert.equal(take.version, 2);
  assert.deepEqual(take.indices, [0, 2, 1, 1, 2, 3]);
  assert.deepEqual(
    b.positions,
    [-4, 2.25, 0, 4, 2.25, 0, -4, -2.25, 0, 4, -2.25, 0],
  );
  assert.ok(a.positions[2] > 0 && a.positions[2] === a.positions[5]);
  assert.ok(a.positions[11] > a.positions[2] && a.positions[11] <= 0.35);
  assert.ok(a.colors[2] > a.colors[0] && a.colors[3] > a.colors[5]);
  assert.ok(a.colors.every((c) => c >= 0 && c <= 1));
  assert.deepEqual(a.colors.slice(6, 9), b.colors.slice(6, 9));
});
test("rejects invalid samples before appending a frame", () => {
  assert.throws(() => createRelief(512, 288), RangeError);
  const { add, take } = createRelief(2, 2);
  const state = new Float32Array(16);
  assert.throws(() => add(1, state), RangeError);
  assert.throws(() => add(0, state.subarray(1)), TypeError);
  add(0, state);
  assert.throws(() => add(0, state), RangeError);
  state[15] = NaN;
  assert.throws(() => add(1, state), RangeError);
  assert.equal(take.frames.length, 1);
});
