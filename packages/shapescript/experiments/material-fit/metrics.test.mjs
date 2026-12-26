import assert from "node:assert/strict";
import test from "node:test";
import { describe, distance } from "./metrics.mjs";

const size = 128;
function stripes(width, horizontal = false, invert = false) {
  const rgb = new Uint8Array(size * size * 3);
  for (let i = 0; i < size * size; i++) {
    const axis = horizontal ? Math.floor(i / size) : i % size;
    const dark = Math.floor(axis / width) % 2 === 0;
    rgb.fill(dark === invert ? 200 : 0, 3 * i, 3 * i + 3);
  }
  return describe(rgb, size);
}

test("flat colors keep RGB means and have zero contrast", () => {
  const rgb = new Uint8Array(size * size * 3);
  for (let i = 0; i < rgb.length; i += 3) rgb.set([10, 80, 90], i);
  const color = describe(rgb, size);
  assert.deepEqual(color.mean, [10, 80, 90]);
  assert.equal(color.contrast, 0);
  assert.equal(distance(color, color), 0);
  assert.ok(distance(color, describe(rgb.fill(80), size)) > 0);
});

test("stripe differences peak at stripe width and vanish after a full period", () => {
  const a = stripes(4);
  assert.ok(Math.abs(a.contrast - 100) < 1e-9);
  assert.equal(a.horizontal[2], 200);
  assert.equal(a.horizontal[3], 0);
  assert.ok(a.vertical.every((v) => v === 0));
});

test("distance favors matching scale and orientation even with inverted stripes", () => {
  const a = stripes(4);
  const shifted = distance(a, stripes(4, false, true));
  for (const b of [stripes(8), stripes(4, true)]) {
    assert.ok(shifted < distance(a, b));
    assert.equal(distance(a, b), distance(b, a));
  }
});

test("rejects malformed RGB data", () => {
  assert.throws(() => describe(new Uint8Array(3), size), RangeError);
});
