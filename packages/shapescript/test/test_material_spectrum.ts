import { it } from "node:test";
import assert from "node:assert/strict";
import { compare } from "../src/cli/materialImage";

function pattern(
  sample: (x: number, y: number) => number,
  width = 64,
  height = 64,
) {
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++)
    rgb.fill(sample(i % width, Math.floor(i / width)), i * 3, i * 3 + 3);
  return { width, height, rgb };
}
const stripe = (i: number) => (i % 8 < 4 ? 0 : 240);
it("separates pattern spacing from translation and rotation", () => {
  const image = pattern(stripe);
  const shifted = compare(
    image,
    pattern((x) => stripe(x + 4)),
  );
  assert.equal(shifted.rmse, 240);
  assert.equal(shifted.spectralDistance, 0);
  assert.equal(shifted.directionalDistance, 0);
  const rotated = compare(
    image,
    pattern((_, y) => stripe(y)),
  );
  assert.equal(rotated.spectralDistance, 0);
  assert.ok(rotated.directionalDistance > 0.6);
  const fine = compare(
    image,
    pattern((x) => stripe(x * 2)),
  );
  assert.ok(fine.spectralDistance > 0.3);
  assert.equal(fine.directionalDistance, 0);
  const diagonal = compare(
    pattern((x, y) => stripe(x + y)),
    pattern((x, y) => stripe(x - y + 64)),
  );
  assert.ok(diagonal.directionalDistance > 0.15);
});
it("preserves variance and shift invariance on rectangular non-power-of-two swatches", () => {
  const sample = (x: number, y: number) => (7 * x + 3 * y * y) % 256;
  const image = pattern(sample, 37, 45);
  const result = compare(
    image,
    pattern((x, y) => sample((x + 8) % 37, (y + 9) % 45), 37, 45),
  );
  assert.ok(result.spectralDistance < 1e-7);
  assert.ok(result.directionalDistance < 1e-7);
  const { bands, residual } = result.reference.spectrum;
  const total = bands.reduce((s, b) => s + b.x + b.y + b.xy, residual);
  const variance =
    image.rgb.reduce(
      (s, v) => s + (v - Number(result.reference.mean[0])) ** 2,
      0,
    ) / image.rgb.length;
  assert.ok(Math.abs(variance - total) < 0.001);
});
it("keeps colour and flatness separate and supports a single row or pixel", () => {
  for (const n of [1, 17]) {
    const flat = pattern(() => 0, n, 1);
    const result = compare(
      flat,
      pattern(() => 255, n, 1),
    );
    assert.equal(result.spectralDistance, 0);
    assert.equal(result.directionalDistance, 0);
    assert.ok(Math.abs(result.meanRgbDistance - 1) < 1e-12);
    if (n > 1)
      assert.equal(compare(flat, pattern(stripe, n, 1)).spectralDistance, 1);
  }
});
